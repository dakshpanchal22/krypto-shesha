// Small generic canvas chart: signed bars (funding) or a line with area (basis).
const AXIS='#5c676e', GRID='#161c21', UP='#2fd48a', DOWN='#ff4d5f';

export function createSeries(host,{type='line',color='#ff9f1a',fmtY=v=>String(v),zero=true,pad=52}={}){
  const canvas=document.createElement('canvas');
  host.appendChild(canvas);
  const ctx=canvas.getContext('2d');
  let pts=[], hover=null;

  function resize(){
    const r=host.getBoundingClientRect(), dpr=window.devicePixelRatio||1;
    canvas.width=Math.max(1,Math.floor(r.width*dpr));
    canvas.height=Math.max(1,Math.floor(r.height*dpr));
    ctx.setTransform(dpr,0,0,dpr,0,0);
    draw();
  }
  const ro=new ResizeObserver(resize); ro.observe(host);

  function draw(){
    const W=canvas.clientWidth||host.clientWidth, H=canvas.clientHeight||host.clientHeight;
    if(!W||!H) return;
    ctx.clearRect(0,0,W,H);
    const padR=pad, padL=4, padT=10, padB=14;
    const plotW=Math.max(1,W-padR-padL), plotH=Math.max(1,H-padT-padB);
    if(!pts.length){
      ctx.fillStyle=AXIS; ctx.font='10px ui-monospace,monospace'; ctx.textAlign='center';
      ctx.fillText('LOADING',W/2,H/2); return;
    }
    let lo=Math.min(...pts.map(p=>p.v)), hi=Math.max(...pts.map(p=>p.v));
    const rawLo=lo, rawHi=hi;
    if(zero){ lo=Math.min(lo,0); hi=Math.max(hi,0); }
    if(hi===lo){ hi=lo+1; lo=lo-1; }
    const padv=(hi-lo)*0.08; lo-=padv; hi+=padv;
    const y=v=>padT+plotH-((v-lo)/(hi-lo))*plotH;
    const n=pts.length;
    const cw=plotW/n;

    // grid + y labels
    ctx.font='9px ui-monospace,monospace'; ctx.textAlign='left';
    for(let g=0;g<3;g++){
      const yy=padT+(plotH/3)*g, val=hi-(hi-lo)*(g/3);
      ctx.strokeStyle=GRID; ctx.beginPath(); ctx.moveTo(padL,yy); ctx.lineTo(W-padR,yy); ctx.stroke();
      ctx.fillStyle=AXIS; ctx.fillText(fmtY(val),W-padR+5,yy+3);
    }
    // zero line
    if(zero&&lo<0&&hi>0){
      ctx.strokeStyle='#2a333a'; ctx.beginPath(); ctx.moveTo(padL,y(0)); ctx.lineTo(W-padR,y(0)); ctx.stroke();
    }

    if(type==='bar'){
      const bw=Math.max(1,cw*0.68);
      pts.forEach((p,i)=>{
        const y0=y(0), y1=y(p.v);
        ctx.fillStyle=p.v>=0?'rgba(47,212,138,.8)':'rgba(255,77,95,.8)';
        ctx.fillRect(padL+cw*i+(cw-bw)/2,Math.min(y0,y1),bw,Math.max(1,Math.abs(y1-y0)));
      });
    } else {
      ctx.strokeStyle=color; ctx.lineWidth=1.2; ctx.beginPath();
      pts.forEach((p,i)=>{ const px=padL+cw*i+cw/2; i?ctx.lineTo(px,y(p.v)):ctx.moveTo(px,y(p.v)); });
      ctx.stroke();
      const g=ctx.createLinearGradient(0,padT,0,padT+plotH);
      g.addColorStop(0,'rgba(255,159,26,.14)'); g.addColorStop(1,'rgba(255,159,26,0)');
      const base=(zero&&rawLo<=0&&rawHi>=0)?y(0):padT+plotH;
      ctx.lineTo(padL+cw*(n-1)+cw/2,base);
      ctx.lineTo(padL+cw/2,base);
      ctx.closePath(); ctx.fillStyle=g; ctx.fill();
    }

    // time labels
    ctx.fillStyle=AXIS; ctx.textAlign='center';
    const steps=Math.min(4,n);
    for(let s=0;s<steps;s++){
      const i=Math.floor(s*(n-1)/(steps-1||1));
      const d=new Date(pts[i].t);
      const lbl=`${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`;
      const first=s===0, last=s===steps-1;
      ctx.textAlign = first?'left':(last?'right':'center');
      const lx = first?padL : (last?W-padR : padL+cw*i+cw/2);
      ctx.fillText(lbl,lx,H-4);
    }

    if(hover!=null&&pts[hover]){
      const px=padL+cw*hover+cw/2;
      ctx.strokeStyle='rgba(120,132,140,.5)'; ctx.beginPath(); ctx.moveTo(px,padT); ctx.lineTo(px,padT+plotH); ctx.stroke();
      ctx.fillStyle='#e6edf2'; ctx.textAlign='right'; ctx.font='9.5px ui-monospace,monospace';
      const d=new Date(pts[hover].t);
      ctx.fillText(`${fmtY(pts[hover].v)}  ${d.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}`,W-padR-2,padT+9);
    }
  }

  canvas.addEventListener('mousemove',e=>{
    const r=canvas.getBoundingClientRect();
    const padR=pad, padL=4, plotW=Math.max(1,r.width-padR-padL);
    const i=Math.floor((e.clientX-r.left-padL)/(plotW/(pts.length||1)));
    hover=(i>=0&&i<pts.length)?i:null; draw();
  });
  canvas.addEventListener('mouseleave',()=>{ hover=null; draw(); });

  resize();
  return { setData(next){ pts=next||[]; draw(); }, redraw:draw, destroy(){ ro.disconnect(); host.innerHTML=''; } };
}
