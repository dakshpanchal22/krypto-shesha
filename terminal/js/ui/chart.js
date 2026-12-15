// Hand-rolled canvas candlestick chart: candles, volume, MAs, crosshair, live last price.
const UP='#2fd48a', DOWN='#ff4d5f', GRID='#161c21', AXIS='#5c676e', AMBER='#ff9f1a', TEAL='#2ee6c8';

function sma(vals,n){
  const out=new Array(vals.length).fill(null); let sum=0;
  for(let i=0;i<vals.length;i++){ sum+=vals[i]; if(i>=n) sum-=vals[i-n]; if(i>=n-1) out[i]=sum/n; }
  return out;
}

export function createChart(host,{onHover}={}){
  const canvas=document.createElement('canvas');
  const legend=document.createElement('div');
  legend.className='chart-legend';
  host.appendChild(canvas); host.appendChild(legend);
  const ctx=canvas.getContext('2d');
  let data=[], hoverIdx=null, mas=[20,50], showVol=true;

  function resize(){
    const r=host.getBoundingClientRect();
    const dpr=window.devicePixelRatio||1;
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
    const padR=64, padB=18, padT=16, padL=6;
    const volH=showVol?Math.max(28,H*0.18):0;
    const priceH=H-padB-padT-volH;
    if(!data.length){
      ctx.fillStyle=AXIS; ctx.font='11px ui-monospace,monospace'; ctx.textAlign='center';
      ctx.fillText('LOADING CANDLES', W/2, H/2); return;
    }
    const closes=data.map(c=>c.c);
    const ma20=sma(closes,mas[0]), ma50=sma(closes,mas[1]);
    let lo=Math.min(...data.map(c=>c.l)), hi=Math.max(...data.map(c=>c.h));
    for(const arr of [ma20,ma50]) for(const v of arr) if(v!=null){ lo=Math.min(lo,v); hi=Math.max(hi,v); }
    const pad=(hi-lo)*0.06||1; lo-=pad; hi+=pad;
    const n=data.length;
    const cw=(W-padR-padL)/n;
    const bw=Math.max(1,Math.min(14,cw*0.66));
    const y=v=>padT+priceH-((v-lo)/(hi-lo))*priceH;
    const x=i=>padL+cw*i+cw/2;

    // grid + price axis
    ctx.font='9.5px ui-monospace,monospace'; ctx.textAlign='left';
    for(let g=0;g<=4;g++){
      const yy=padT+(priceH/4)*g;
      ctx.strokeStyle=GRID; ctx.beginPath(); ctx.moveTo(padL,yy); ctx.lineTo(W-padR,yy); ctx.stroke();
      const pv=hi-(hi-lo)*(g/4);
      ctx.fillStyle=AXIS; ctx.fillText(pv>=1000?pv.toFixed(0):pv>=1?pv.toFixed(2):pv.toFixed(5), W-padR+5, yy+3);
    }
    // volume
    if(showVol){
      const vmax=Math.max(...data.map(c=>c.v))||1;
      const vy=padT+priceH+8;
      data.forEach((c,i)=>{
        const h=Math.max(1,(c.v/vmax)*(volH-10));
        ctx.fillStyle=c.c>=c.o?'rgba(47,212,138,.35)':'rgba(255,77,95,.35)';
        ctx.fillRect(x(i)-bw/2, vy+volH-10-h, bw, h);
      });
    }
    // candles
    data.forEach((c,i)=>{
      const up=c.c>=c.o;
      ctx.strokeStyle=up?UP:DOWN; ctx.fillStyle=up?UP:DOWN;
      ctx.beginPath(); ctx.moveTo(x(i),y(c.h)); ctx.lineTo(x(i),y(c.l)); ctx.stroke();
      const top=y(Math.max(c.o,c.c)), bot=y(Math.min(c.o,c.c));
      const hgt=Math.max(1,bot-top);
      if(up){ ctx.fillStyle='rgba(47,212,138,.85)'; ctx.fillRect(x(i)-bw/2,top,bw,hgt); }
      else { ctx.fillStyle='rgba(255,77,95,.85)'; ctx.fillRect(x(i)-bw/2,top,bw,hgt); }
    });
    // moving averages
    const line=(arr,color)=>{
      ctx.strokeStyle=color; ctx.lineWidth=1; ctx.beginPath(); let started=false;
      arr.forEach((v,i)=>{ if(v==null) return; if(!started){ ctx.moveTo(x(i),y(v)); started=true; } else ctx.lineTo(x(i),y(v)); });
      ctx.stroke();
    };
    line(ma20,'rgba(255,159,26,.85)'); line(ma50,'rgba(46,230,200,.7)');

    // last price marker
    const last=data[n-1].c, ly=y(last);
    ctx.strokeStyle='rgba(255,159,26,.45)'; ctx.setLineDash([3,3]);
    ctx.beginPath(); ctx.moveTo(padL,ly); ctx.lineTo(W-padR,ly); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle=AMBER; ctx.fillRect(W-padR+1,ly-6,padR-1,12);
    ctx.fillStyle='#08090a'; ctx.font='9.5px ui-monospace,monospace'; ctx.textAlign='left';
    ctx.fillText(last>=1000?last.toFixed(1):last>=1?last.toFixed(3):last.toFixed(6), W-padR+4, ly+3.5);

    // time axis
    ctx.fillStyle=AXIS; ctx.textAlign='center';
    const steps=Math.min(6,n);
    for(let s=0;s<steps;s++){
      const i=Math.floor(s*(n-1)/(steps-1||1));
      const d=new Date(data[i].t);
      const lbl=n>200
        ? `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`
        : `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
      const first=s===0, last=s===steps-1;
      ctx.textAlign = first?'left':(last?'right':'center');
      ctx.fillText(lbl, first?padL:(last?W-padR:x(i)), H-6);
    }

    // crosshair
    if(hoverIdx!=null&&data[hoverIdx]){
      const c=data[hoverIdx], hx=x(hoverIdx);
      ctx.strokeStyle='rgba(120,132,140,.5)'; ctx.beginPath(); ctx.moveTo(hx,padT); ctx.lineTo(hx,H-padB); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(padL,y(c.c)); ctx.lineTo(W-padR,y(c.c)); ctx.stroke();
      const d=new Date(c.t);
      legend.innerHTML=`<span>O <b>${fmt(c.o)}</b></span><span>H <b>${fmt(c.h)}</b></span><span>L <b>${fmt(c.l)}</b></span>`+
        `<span>C <b class="${c.c>=c.o?'up':'down'}">${fmt(c.c)}</b></span><span>V <b>${fmtV(c.v)}</b></span>`+
        `<span>${d.toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</span>`;
    } else {
      const c=data[n-1];
      legend.innerHTML=`<span class="${c.c>=c.o?'up':'down'}"><b>${fmt(c.c)}</b></span>`+
        `<span style="color:#ff9f1a">MA${mas[0]}</span><span style="color:#2ee6c8">MA${mas[1]}</span>`+
        `<span class="dim">${data.length} bars</span>`;
    }
  }
  const fmt=v=>v>=1000?v.toFixed(1):v>=1?v.toFixed(3):v.toFixed(6);
  const fmtV=v=>v>=1e6?(v/1e6).toFixed(1)+'M':v>=1e3?(v/1e3).toFixed(1)+'K':v.toFixed(1);

  function idxFromEvent(e){
    const r=canvas.getBoundingClientRect();
    const padL=6, padR=64;
    const cw=(r.width-padL-padR)/data.length;
    const i=Math.floor((e.clientX-r.left-padL)/cw);
    return i>=0&&i<data.length?i:null;
  }
  canvas.addEventListener('mousemove',e=>{ hoverIdx=idxFromEvent(e); draw(); if(onHover) onHover(data[hoverIdx||data.length-1]); });
  canvas.addEventListener('mouseleave',()=>{ hoverIdx=null; draw(); });

  resize();
  return {
    setData(next){ data=next||[]; if(hoverIdx!=null) hoverIdx=Math.min(hoverIdx,Math.max(0,data.length-1)); draw(); },
    setCursor(i){
      if(i==null||!data.length){ hoverIdx=null; draw(); return null; }
      hoverIdx=Math.max(0,Math.min(data.length-1,i)); draw(); return hoverIdx;
    },
    stepCursor(d){
      const start=hoverIdx==null?data.length-1:hoverIdx;
      return this.setCursor(start+d);
    },
    cursor(){ return hoverIdx; },
    bar(){ return hoverIdx==null?null:data[hoverIdx]; },
    bars(){ return data.length; },
    setMA(list){ mas=list; draw(); },
    redraw:draw,
    destroy(){ ro.disconnect(); host.innerHTML=''; }
  };
}
