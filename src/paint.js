import React, { useRef, useState, useEffect } from "react";
import jsPDF from "jspdf";
import { 
  Brush, Eraser, Type, MousePointer2, 
  Download, Undo, Redo, Trash2, 
  Sun, Moon, Circle, Square, Minus, 
  Check, X, PaintBucket, Pipette,
  Image as ImageIcon, Grid3X3, ZoomIn, Columns, Minus as ZoomOut
} from "lucide-react";

const Paint = () => {
  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const parentRef = useRef(null);
  const fileInputRef = useRef(null);
  
  // --- Global State ---
  const [theme, setTheme] = useState("dark");
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [showGrid, setShowGrid] = useState(false);
  
  // --- Drawing State ---
  const [tool, setTool] = useState("pen"); 
  const [color, setColor] = useState("#3b82f6");
  const [brushSize, setBrushSize] = useState(8);
  const [opacity, setOpacity] = useState(1);
  const [isDrawing, setIsDrawing] = useState(false);
  const [symmetryMode, setSymmetryMode] = useState(false);
  
  // History
  const [history, setHistory] = useState([]);
  const [historyStep, setHistoryStep] = useState(-1);
  
  // Coordinates & Snapshots
  const [lastPos, setLastPos] = useState({ x: 0, y: 0 });
  const [snapshot, setSnapshot] = useState(null); 
  const [startPos, setStartPos] = useState({ x: 0, y: 0 });

  // Text State
  const [textPos, setTextPos] = useState(null);
  const [textValue, setTextValue] = useState("");

  const themes = {
    dark: { bg: "#121212", panel: "#1e1e1e", text: "#ffffff", border: "#333", hover: "#2d2d2d" },
    light: { bg: "#f3f4f6", panel: "#ffffff", text: "#1f2937", border: "#e5e7eb", hover: "#f9fafb" }
  };
  const t = themes[theme];

  // --- Initialization ---
  useEffect(() => {
    initCanvas();
    window.addEventListener('resize', initCanvas);
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', initCanvas);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []); 

  const initCanvas = () => {
    const canvas = canvasRef.current;
    const parent = parentRef.current;
    if (!canvas || !parent) return;

    let prevContent = null;
    if (ctxRef.current && history.length > 0) prevContent = canvas.toDataURL();

    const dpr = window.devicePixelRatio || 1;
    canvas.width = parent.clientWidth * dpr;
    canvas.height = parent.clientHeight * dpr;
    canvas.style.width = `${parent.clientWidth}px`;
    canvas.style.height = `${parent.clientHeight}px`;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    
    if (!prevContent) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, parent.clientWidth, parent.clientHeight);
        saveHistory();
    }
    ctxRef.current = ctx;

    if (prevContent) {
       const img = new Image();
       img.src = prevContent;
       img.onload = () => ctx.drawImage(img, 0, 0, parent.clientWidth, parent.clientHeight);
    }
  };

  // --- Helper: Correct Mouse Position with Zoom ---
  const getPos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    let clientX, clientY;
    
    if (e.touches && e.touches.length > 0) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    return { 
      x: (clientX - rect.left) / zoom, 
      y: (clientY - rect.top) / zoom 
    };
  };

  // --- FEATURE: Flood Fill ---
  const hexToRgb = (hex) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16), a: 255 } : null;
  };

  const floodFill = (startX, startY, fillColor) => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width;
    const height = canvas.height;
    
    const x = Math.floor(startX * dpr);
    const y = Math.floor(startY * dpr);

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    
    const startPos = (y * width + x) * 4;
    const [startR, startG, startB, startA] = [data[startPos], data[startPos+1], data[startPos+2], data[startPos+3]];
    const fill = hexToRgb(fillColor);
    
    if (!fill || (startR === fill.r && startG === fill.g && startB === fill.b && startA === fill.a)) return;

    const match = (pos) => data[pos] === startR && data[pos+1] === startG && data[pos+2] === startB && data[pos+3] === startA;
    const colorPixel = (pos) => { data[pos] = fill.r; data[pos+1] = fill.g; data[pos+2] = fill.b; data[pos+3] = 255; };

    const stack = [[x, y]];
    while(stack.length) {
      const [cx, cy] = stack.pop();
      const pos = (cy * width + cx) * 4;
      if(cx >= 0 && cx < width && cy >= 0 && cy < height && match(pos)) {
        colorPixel(pos);
        stack.push([cx+1, cy], [cx-1, cy], [cx, cy+1], [cx, cy-1]);
      }
    }
    ctx.putImageData(imageData, 0, 0);
    saveHistory();
  };

  // --- FEATURE: Image Import ---
  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const ctx = ctxRef.current;
          const x = (canvasRef.current.width / window.devicePixelRatio - 300) / 2;
          const y = (canvasRef.current.height / window.devicePixelRatio - 300) / 2;
          ctx.drawImage(img, x, y, 300, 300 * (img.height/img.width));
          saveHistory();
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(file);
    }
  };

  // --- FEATURE: Filters ---
  const applyFilter = (filterType) => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    const width = canvas.width;
    const height = canvas.height;
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
        if (filterType === 'grayscale') {
            const avg = (data[i] + data[i+1] + data[i+2]) / 3;
            data[i] = avg; data[i+1] = avg; data[i+2] = avg;
        } else if (filterType === 'invert') {
            data[i] = 255 - data[i];
            data[i+1] = 255 - data[i+1];
            data[i+2] = 255 - data[i+2];
        } else if (filterType === 'sepia') {
           const r = data[i], g = data[i+1], b = data[i+2];
           data[i] = r * 0.393 + g * 0.769 + b * 0.189;
           data[i+1] = r * 0.349 + g * 0.686 + b * 0.168;
           data[i+2] = r * 0.272 + g * 0.534 + b * 0.131;
        }
    }
    ctx.putImageData(imgData, 0, 0);
    saveHistory();
  };

  // --- Drawing Logic ---
  const startDrawing = (e) => {
    if (e.cancelable) e.preventDefault();
    const { x, y } = getPos(e);

    if (tool === 'picker') {
        const p = ctxRef.current.getImageData(x * window.devicePixelRatio, y * window.devicePixelRatio, 1, 1).data;
        const hex = "#" + [p[0], p[1], p[2]].map(c => c.toString(16).padStart(2, "0")).join("");
        setColor(hex); 
        setTool("pen");
        return;
    }
    if (tool === 'fill') {
        floodFill(x, y, color);
        return;
    }
    if (tool === 'text') {
        setTextPos({ x, y });
        setTextValue("");
        return;
    }
    
    setIsDrawing(true);
    setStartPos({ x, y });
    setLastPos({ x, y });

    const ctx = ctxRef.current;
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.moveTo(x, y);

    if (['line', 'rect', 'circle'].includes(tool)) {
        setSnapshot(ctx.getImageData(0, 0, canvasRef.current.width, canvasRef.current.height));
    }

    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    
    if (tool === 'neon') {
       ctx.shadowBlur = 15; ctx.shadowColor = color;
    } 
  };

  const draw = (e) => {
    if (!isDrawing) return;
    if (e.cancelable) e.preventDefault();
    const { x, y } = getPos(e);
    const ctx = ctxRef.current;

    // Shapes Preview
    if (['line', 'rect', 'circle'].includes(tool)) {
      if (snapshot) ctx.putImageData(snapshot, 0, 0);
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = brushSize;
      const w = x - startPos.x;
      const h = y - startPos.y;
      
      if (tool === 'line') ctx.lineTo(x, y);
      else if (tool === 'rect') ctx.strokeRect(startPos.x, startPos.y, w, h);
      else if (tool === 'circle') {
         const r = Math.sqrt(w*w + h*h);
         ctx.arc(startPos.x, startPos.y, r, 0, 2 * Math.PI);
      }
      ctx.stroke();
      return;
    }

    if (tool === 'spray') {
      ctx.fillStyle = color;
      for (let i = 0; i < brushSize * 3; i++) {
        const r = Math.random() * brushSize * 2;
        const a = Math.random() * Math.PI * 2;
        ctx.fillRect(x + Math.cos(a)*r, y + Math.sin(a)*r, 1, 1);
      }
    } else {
        // Standard Drawing
        ctx.lineWidth = brushSize;
        ctx.lineCap = tool === 'calligraphy' ? 'square' : 'round';
        ctx.strokeStyle = tool === 'eraser' ? '#000' : color;
        
        ctx.beginPath();
        ctx.moveTo(lastPos.x, lastPos.y);
        ctx.lineTo(x, y);
        ctx.stroke();

        // Symmetry
        if (symmetryMode && tool !== 'eraser') {
            const width = canvasRef.current.width / window.devicePixelRatio;
            ctx.beginPath();
            ctx.moveTo(width - lastPos.x, lastPos.y);
            ctx.lineTo(width - x, y);
            ctx.stroke();
        }
    }
    setLastPos({ x, y });
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    ctxRef.current.closePath();
    saveHistory();
  };

  const commitText = () => {
    if (textValue) {
        ctxRef.current.font = `bold ${brushSize * 3}px Arial`;
        ctxRef.current.fillStyle = color;
        ctxRef.current.globalCompositeOperation = 'source-over';
        ctxRef.current.shadowBlur = 0;
        ctxRef.current.fillText(textValue, textPos.x, textPos.y);
        saveHistory();
    }
    setTextPos(null);
  };

  const saveHistory = () => {
    const data = canvasRef.current.toDataURL();
    const newHist = history.slice(0, historyStep + 1);
    newHist.push(data);
    setHistory(newHist);
    setHistoryStep(newHist.length - 1);
  };

  const undo = () => {
    if (historyStep > 0) {
      setHistoryStep(prev => prev - 1);
      loadImg(history[historyStep - 1]);
    }
  };
  const redo = () => {
    if (historyStep < history.length - 1) {
      setHistoryStep(prev => prev + 1);
      loadImg(history[historyStep + 1]);
    }
  };
  const loadImg = (src) => {
      const img = new Image(); img.src = src;
      img.onload = () => {
          ctxRef.current.globalCompositeOperation = 'source-over';
          ctxRef.current.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
          ctxRef.current.drawImage(img, 0, 0, canvasRef.current.width/window.devicePixelRatio, canvasRef.current.height/window.devicePixelRatio);
      }
  };

  const downloadFile = (fmt) => {
     const canvas = canvasRef.current;
     const link = document.createElement("a");
     link.download = `art.${fmt}`;
     link.href = canvas.toDataURL(`image/${fmt}`);
     link.click();
  };

  return (
    <div style={{ ...styles.container, background: t.bg, color: t.text }}>
      <input type="file" ref={fileInputRef} style={{display:'none'}} onChange={handleImageUpload} accept="image/*"/>
      
      {/* Sidebar */}
      <div style={{ ...styles.sidebar, background: t.panel, borderColor: t.border }}>
         <div style={styles.brand}><Brush size={20}/> <span>ProPaint</span></div>
         
         <div style={styles.sectionTitle}>TOOLS</div>
         <div style={styles.toolGrid}>
            <button title="Pen" onClick={()=>setTool('pen')} style={styles.toolBtn(tool==='pen', t)}><MousePointer2 size={20}/></button>
            <button title="Eraser" onClick={()=>setTool('eraser')} style={styles.toolBtn(tool==='eraser', t)}><Eraser size={20}/></button>
            <button title="Fill" onClick={()=>setTool('fill')} style={styles.toolBtn(tool==='fill', t)}><PaintBucket size={20}/></button>
            <button title="Picker" onClick={()=>setTool('picker')} style={styles.toolBtn(tool==='picker', t)}><Pipette size={20}/></button>
            <button title="Text" onClick={()=>setTool('text')} style={styles.toolBtn(tool==='text', t)}><Type size={20}/></button>
            <button title="Import Image" onClick={()=>fileInputRef.current.click()} style={styles.toolBtn(false, t)}><ImageIcon size={20}/></button>
         </div>

         <div style={styles.sectionTitle}>SHAPES</div>
         <div style={styles.toolGrid}>
            <button onClick={()=>setTool('line')} style={styles.toolBtn(tool==='line', t)}><Minus size={20}/></button>
            <button onClick={()=>setTool('rect')} style={styles.toolBtn(tool==='rect', t)}><Square size={20}/></button>
            <button onClick={()=>setTool('circle')} style={styles.toolBtn(tool==='circle', t)}><Circle size={20}/></button>
            <button title="Symmetry Mode" onClick={()=>setSymmetryMode(!symmetryMode)} style={styles.toolBtn(symmetryMode, t)}><Columns size={20}/></button>
         </div>
         
         <div style={styles.sectionTitle}>FILTERS</div>
         <div style={styles.toolGrid}>
            <button onClick={()=>applyFilter('grayscale')} style={styles.toolBtn(false, t)} title="Grayscale"><div style={{width:15, height:15, background:'#888', borderRadius:'50%'}}/></button>
            <button onClick={()=>applyFilter('sepia')} style={styles.toolBtn(false, t)} title="Sepia"><div style={{width:15, height:15, background:'#704214', borderRadius:'50%'}}/></button>
            <button onClick={()=>applyFilter('invert')} style={styles.toolBtn(false, t)} title="Invert"><div style={{width:15, height:15, background:'linear-gradient(to right, white 50%, black 50%)', borderRadius:'50%'}}/></button>
            <button onClick={()=>setShowGrid(!showGrid)} style={styles.toolBtn(showGrid, t)} title="Grid"><Grid3X3 size={20}/></button>
         </div>
      </div>

      {/* Main */}
      <div style={styles.main}>
        <div style={{ ...styles.header, background: t.panel, borderColor: t.border }}>
           <div style={styles.controls}>
              <input type="color" value={color} onChange={e=>setColor(e.target.value)} style={styles.colorPicker}/>
              <input type="range" min="1" max="50" value={brushSize} onChange={e=>setBrushSize(parseInt(e.target.value))} style={{width: 80}} title="Size"/>
              <input type="range" min="0.1" max="1" step="0.1" value={opacity} onChange={e=>setOpacity(parseFloat(e.target.value))} style={{width: 80}} title="Opacity"/>
              <div style={styles.divider(t)}></div>
              <button onClick={()=>setZoom(z => Math.max(0.5, z - 0.1))} style={styles.iconBtn(t)}><ZoomOut size={16}/></button>
              <span style={{fontSize:12}}>{Math.round(zoom*100)}%</span>
              <button onClick={()=>setZoom(z => Math.min(3, z + 0.1))} style={styles.iconBtn(t)}><ZoomIn size={16}/></button>
           </div>
           
           <div style={styles.controls}>
              <button onClick={undo} style={styles.iconBtn(t)} title="Undo (Ctrl+Z)"><Undo size={18}/></button>
              <button onClick={redo} style={styles.iconBtn(t)} title="Redo (Ctrl+Y)"><Redo size={18}/></button>
              <button onClick={()=>{ ctxRef.current.fillStyle="#fff"; ctxRef.current.fillRect(0,0,canvasRef.current.width,canvasRef.current.height); saveHistory();}} style={styles.iconBtn(t)} title="Clear"><Trash2 size={18}/></button>
              <button onClick={()=>setTheme(theme==='dark'?'light':'dark')} style={styles.iconBtn(t)}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button>
              <button onClick={()=>setShowExportMenu(!showExportMenu)} style={{...styles.btn, background: color}}>Download</button>
              {showExportMenu && (
                <div style={styles.dropdown(t)}>
                    {['png','jpg'].map(f => <div key={f} onClick={()=>downloadFile(f)} style={styles.dropItem(t)}>{f.toUpperCase()}</div>)}
                </div>
              )}
           </div>
        </div>

        <div style={{flex:1, overflow:'auto', position:'relative', display:'flex', justifyContent:'center', alignItems:'center', background: theme==='dark'?'#000':'#ddd'}}>
            <div ref={parentRef} style={{ width: '80%', height: '80%', position: 'relative', transform: `scale(${zoom})`, transformOrigin: 'center center', boxShadow: '0 0 20px rgba(0,0,0,0.5)' }}>
                {showGrid && <div style={{...styles.gridOverlay, backgroundSize: `${20}px ${20}px`, backgroundImage: `linear-gradient(to right, #ccc 1px, transparent 1px), linear-gradient(to bottom, #ccc 1px, transparent 1px)`}}/>}
                <canvas 
                    ref={canvasRef}
                    onMouseDown={startDrawing} onMouseMove={draw} onMouseUp={stopDrawing} onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing} onTouchMove={draw} onTouchEnd={stopDrawing}
                    style={{display:'block', cursor: tool==='text'?'text':'crosshair', background:'#fff'}}
                />
                {textPos && (
                    <div style={{position:'absolute', left:textPos.x, top:textPos.y, zIndex:10, display:'flex'}}>
                        <input autoFocus value={textValue} onChange={e=>setTextValue(e.target.value)} onKeyDown={e=>e.key==='Enter'&&commitText()} style={styles.floatInput}/>
                        <button onClick={commitText} style={{background:color, border:'none', color:'#fff'}}><Check size={14}/></button>
                    </div>
                )}
            </div>
        </div>
      </div>
    </div>
  );
};

const styles = {
  container: { height: '100vh', display: 'flex', fontFamily: 'sans-serif', overflow: 'hidden' },
  
  // ✅ SCROLLING FIX: Added overflowY and scrollbar styling
  sidebar: { 
    width: '60px', 
    borderRight: '1px solid', 
    display: 'flex', 
    flexDirection: 'column', 
    alignItems: 'center', 
    padding: '10px 0', 
    zIndex: 20, 
    overflowY: 'auto', 
    scrollbarWidth: 'none' 
  },
  
  // ✅ SIZE FIX: Added flexShrink: 0 so items don't get squished
  brand: { marginBottom: 20, color: '#3b82f6', fontWeight: 'bold', display: 'flex', flexDirection: 'column', alignItems: 'center', fontSize: 10, flexShrink: 0 },
  sectionTitle: { fontSize: 9, fontWeight: 'bold', opacity: 0.5, marginTop: 15, marginBottom: 5, flexShrink: 0 },
  toolGrid: { display: 'flex', flexDirection: 'column', gap: 5, width: '100%', alignItems: 'center', flexShrink: 0 },
  
  toolBtn: (active, t) => ({
    width: 40, height: 40, borderRadius: 8, border: active ? `2px solid #3b82f6` : 'none',
    background: active ? (t.text === '#ffffff' ? '#333' : '#e5e7eb') : 'transparent', color: t.text, cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center',
    flexShrink: 0 
  }),
  
  main: { flex: 1, display: 'flex', flexDirection: 'column' },
  header: { height: 50, borderBottom: '1px solid', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 15px', zIndex: 10 },
  controls: { display: 'flex', alignItems: 'center', gap: 10 },
  colorPicker: { width: 30, height: 30, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' },
  divider: (t) => ({ width: 1, height: 20, background: t.border, margin: '0 5px' }),
  iconBtn: (t) => ({ background: 'transparent', border: 'none', color: t.text, cursor: 'pointer', padding: 5 }),
  btn: { border: 'none', padding: '6px 12px', borderRadius: 4, color: '#fff', cursor: 'pointer', fontSize: 12 },
  dropdown: (t) => ({ position: 'absolute', top: 45, right: 10, background: t.panel, border: `1px solid ${t.border}`, borderRadius: 4, width: 100 }),
  dropItem: (t) => ({ padding: 10, cursor: 'pointer', fontSize: 12, borderBottom: `1px solid ${t.border}`, color: t.text }),
  gridOverlay: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5, opacity: 0.3 },
  floatInput: { border: '1px solid #333', padding: 2, fontSize: 14 }
};

export default Paint;