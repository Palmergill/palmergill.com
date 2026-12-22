// Each object: its shape and surface (GLSL), and the print or relief painted for it.
const wood = `
vec3 woodc(vec3 p,vec3 a,vec3 b,float s){ p*=s; float r=length(p.yz*vec2(1.,1.4)+vec2(3.+.5*vn(p.xy*.7),2.)+.12*vn3(p*vec3(.6,2.,2.)));
 float ring=fract(r*7.); ring=smoothstep(0.,.75,ring)*smoothstep(1.,.86,ring); float fib=vn3(p*vec3(5.,90.,90.))*.6+vn3(p*vec3(2.,30.,30.))*.4;
 return mix(a,b,clamp(ring*.6+fib*.5-.1,0.,1.)); }`;
const slab = (paint) => `
#define TOP .2
#define EPS .004
#define SHADE(d) 1.
// a sawn board: rings of a wandering trunk, cut lengthwise, then pores and fibres
float ring(vec2 p,out float r){ float y=p.y+.5*(fbm(vec2(p.x*.09,p.y*.2)+4.)-.5)*2.; float plank=floor(p.y/2.6+.13); float cx=(h21(vec2(plank,3.))-.5)*1.6+plank*2.6+1.; float dy=(y-cx); float depth=.35+.5*fbm(vec2(p.x*.11+plank*9.,1.))+.012*p.x*p.x*(h21(vec2(plank,8.))-.3); r=sqrt(dy*dy+depth*depth*1.6)*7.5+.16*fbm(p*vec2(.35,3.)); float f=fract(r); return smoothstep(0.,.8,f)*smoothstep(1.,.88,f); }
float pore(vec2 p){ float a=vn(p*vec2(5.,95.)),b=vn(p*vec2(9.,170.)+7.); return smoothstep(.66,.85,a)*.7+smoothstep(.7,.9,b)*.6; }
float seam(vec2 p){ float k=(p.y/2.6+.13); return smoothstep(.0055,.001,abs(k-floor(k+.5))); }
vec2 map(vec3 p){ return vec2(p.z-.02+.0035*pore(p.xy)+.012*seam(p.xy)+.0012*fbm(p.xy*vec2(3.,40.)),1.); }
Mat mat(vec3 p,vec3 n,float id){ vec2 q=p.xy; float r; float g=ring(q,r); float plank=floor(q.y/2.6+.13); float fib=vn(q*vec2(2.2,60.))*.5+vn(q*vec2(6.,210.))*.5; float fig=fbm(q*vec2(.55,1.6)+plank*5.);
 ${paint} }`;
module.exports = {
  desk: { half: [8, 5], size: [2200, 1375], quality: .66, spp: 200, glsl: slab(`vec3 c=mix(vec3(.215,.10,.045),vec3(.10,.043,.019),g*.62); c*=.62+.5*fib+.5*fig; c=mix(c,vec3(.30,.155,.075),.25*smoothstep(.55,.8,fig)); c*=1.-.55*pore(q); c*=.94+.16*h21(vec2(plank,2.)); c*=1.-.6*seam(q);
 c*=.62+.72*exp(-dot((q-vec2(-2.4,2.))*vec2(.2,.3),(q-vec2(-2.4,2.))*vec2(.2,.3))); return Mat(c,.42+.2*fib,0.,.55);`) },
  floor: { half: [6, 1.4], size: [240, 56], glsl: slab(`vec3 c=mix(vec3(.16,.13,.105),vec3(.09,.07,.055),g*.6)*(.8+.4*fig); c*=1.-.7*seam(q*vec2(1.,1.)); return Mat(c,.6,0.,.2);`) },

  btc: { half: [1, 1], size: [420, 420], relief: [1024, 1024, 3], glsl: `
#define TOP .3
#define EPS .0016
#define SHADE(d) 1.
float face(vec2 p){ return hx(p/1.7+.5); }
vec2 map(vec3 p){ float r=length(p.xy); if(r>1.&&p.z<.3) return vec2(r-.9,1.); float a=atan(p.y,p.x); float R0=.82+.005*cos(a*150.)*step(p.z,.12);
 float d=ext(r-R0,p.z-.075,.075,.016); float h=.112+.034*face(p.xy); d=max(d,(p.z-h)*.6); return vec2(d*.8,1.); }
Mat mat(vec3 p,vec3 n,float id){ float h=face(p.xy); float s=vn(R(.6)*p.xy*vec2(6.,260.))*vn(p.xy*9.); float sm=fbm(p.xy*5.);
 return Mat(mix(vec3(.60,.27,.045),vec3(1.,.62,.17),clamp(.35+h*.9,0.,1.))*(.9+.1*sm),.16+.16*s+.12*sm*(1.-h),1.,1.); }`,
    paint(c, W, relief) { const q = relief.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, W, W); q.translate(W / 2, W / 2);
      const k = W / 1.7; q.strokeStyle = '#fff'; q.fillStyle = '#fff'; q.lineWidth = .05 * k; q.beginPath(); q.arc(0, 0, .79 * k, 0, 7); q.stroke();
      for (let i = 0; i < 96; i++) { const a = i / 96 * Math.PI * 2; q.beginPath(); q.arc(Math.cos(a) * .735 * k, Math.sin(a) * .735 * k, .011 * k, 0, 7); q.fill(); }
      q.lineWidth = .008 * k; q.beginPath(); q.arc(0, 0, .52 * k, 0, 7); q.stroke();
      const t = 'PALMER GILL  ·  AUSTIN, TEXAS  ·  '; q.font = `700 ${.105 * k}px Georgia`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillStyle = '#ddd';
      [...t].forEach((ch, i) => { q.save(); q.rotate(i / t.length * Math.PI * 2 - 1.2); q.fillText(ch, 0, -.625 * k); q.restore(); });
      q.rotate(.2); q.strokeStyle = '#fff'; q.lineWidth = .092 * k; q.lineJoin = 'round'; const u = .0125 * k;
      q.stroke(new Path2D(`M${-10 * u} ${-22 * u}V${22 * u}M${-19 * u} ${-22 * u}H${4 * u}C${20 * u} ${-22 * u} ${20 * u} ${-1 * u} ${4 * u} ${-1 * u}H${-10 * u}M${4 * u} ${-1 * u}C${24 * u} ${-1 * u} ${24 * u} ${22 * u} ${4 * u} ${22 * u}H${-19 * u}`));
      q.lineWidth = .07 * k; q.stroke(new Path2D(`M${-5 * u} ${-22 * u}V${-32 * u}M${5 * u} ${-22 * u}V${-32 * u}M${-5 * u} ${22 * u}V${32 * u}M${5 * u} ${22 * u}V${32 * u}`)); } },

  casino: { half: [1.2, 1], size: [640, 533], tex: [2048, 1024], glsl: `
#define TOP .6
#define EPS .0012
#define SHADE(d) 1.
const vec2 CH=vec2(.42,.62);
vec3 c1(vec3 p){ p.xy-=vec2(-.42,.08); p.xy=R(-.24)*p.xy; p.z-=.012+.05*p.x*p.x; return p; }
vec3 c2(vec3 p){ p.xy-=vec2(.16,.1); p.xy=R(.17)*p.xy; p.z-=.034+.045*p.x*p.x+.012*p.y*p.y; return p; }
vec4 chp(int i){ return i==0?vec4(.56,-.42,.0,.3):i==1?vec4(.575,-.405,.075,1.1):i==2?vec4(.55,-.425,.15,2.):i==3?vec4(.08,-.62,.045,.7):vec4(.09,-.6,.12,1.7); }
float chip(vec3 p){ float r=length(p.xy); float d=ext(r-.27,p.z-.0375,.036,.01); float g=smoothstep(.004,.0,abs(r-.185)-.003)*.004; return d+g*step(.06,p.z); }
vec2 map(vec3 p){ vec3 a=c1(p),b=c2(p); vec2 d=vec2(ext(box2(a.xy,CH,.055),a.z,.005,.002)*.8,1.); d=U(d,vec2(ext(box2(b.xy,CH,.055),b.z,.005,.002)*.8,2.));
 for(int i=0;i<5;i++){ vec4 c=chp(i); d=U(d,vec2(chip(p-c.xyz),3.+float(i))); } return d; }
Mat mat(vec3 p,vec3 n,float id){ if(id<2.5){ vec3 q=id<1.5?c1(p):c2(p); vec2 uv=(q.xy/CH*.5+.5); vec3 c=vec3(.9,.88,.83); if(q.z>.002) c=tx(vec2((uv.x+(id<1.5?0.:1.))*.349609,uv.y)).rgb; return Mat(c*.93,.22+.05*vn(q.xy*300.),0.,1.); }
 vec4 k=chp(int(id-2.5)); vec3 q=p-k.xyz; q.xy=R(k.w)*q.xy; float r=length(q.xy),a=atan(q.y,q.x);
 vec3 b=id<3.5?vec3(.03,.07,.2):id<4.5?vec3(.5,.03,.035):id<5.5?vec3(.02,.17,.08):id<6.5?vec3(.5,.03,.035):vec3(.025,.025,.03);
 float sp=smoothstep(.02,-.02,abs(fract(a/(2.*PI)*6.)-.5)-.2); vec3 c=mix(b,vec3(.86,.83,.76),sp*step(.2,r));
 if(r<.182&&q.z>.05){ vec4 t=tx(vec2(.7031+(q.x/.182*.5+.5)*.25,.5+(q.y/.182*.5+.5)*.5)); c=mix(c,t.rgb,1.); }
 float dirt=fbm(q.xy*14.); return Mat(c*(.86+.2*dirt),.38,0.,.8); }`,
    paint(tex) { const q = tex.getContext('2d'); q.fillStyle = '#fbf9f3'; q.fillRect(0, 0, 2048, 1024);
      const suit = { S: 'M0-50C18-22 58 2 50 32C42 54 16 50 7 32C8 46 14 56 24 62H-24C-14 56-8 46-7 32C-16 50-42 54-50 32C-58 2-18-22 0-50Z', H: 'M0 56C-20 26-56 6-52-24C-48-52-12-54 0-24C12-54 48-52 52-24C56 6 20 26 0 56Z' };
      [['S', '#15130f'], ['H', '#b5121b']].forEach(([s, col], i) => { q.save(); q.translate(i * 716 + 358, 512); q.fillStyle = col; const P = new Path2D(suit[s]);
        q.save(); q.scale(2.5, 2.5); q.fill(P); q.restore(); for (const f of [0, 1]) { q.save(); q.rotate(f * Math.PI); q.font = '700 128px Georgia'; q.textAlign = 'center'; q.fillText('A', -282, -368); q.translate(-282, -290); q.scale(.78, .78); q.fill(P); q.restore(); } q.restore(); });
      q.translate(1440 + 256, 256); q.fillStyle = '#f2ead6'; q.beginPath(); q.arc(0, 0, 256, 0, 7); q.fill(); q.strokeStyle = '#b48a3c'; q.lineWidth = 10; q.beginPath(); q.arc(0, 0, 205, 0, 7); q.stroke(); q.fillStyle = '#2a241c'; q.font = '700 170px Georgia'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('100', 0, 8); q.font = '700 44px Georgia'; q.fillText('AUSTIN', 0, -118); q.fillText('TEXAS', 0, 128); } },

  stadium: { half: [1.12, .76], size: [680, 461], glsl: `
#define TOP 1.3
#define EPS .0016
#define SHADE(d) 1.
float cell(vec2 p){ vec2 i=floor(p),f=fract(p); float m=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 r=g+.5+.38*(vec2(h21(i+g),h21(i+g+7.3))*2.-1.)-f; m=min(m,dot(r,r)); } return sqrt(m); }
const float RR=1.0742,DD=.5542;
float ves(vec2 p){ p=abs(p); float b=sqrt(RR*RR-DD*DD); return ((p.y-b)*DD>p.x*b)?length(p-vec2(0.,b)):length(p-vec2(-DD,0.))-RR; }
vec3 loc(vec3 p){ p.z-=.53; p.yz=R(.16)*p.yz; return p; }
float rad(float x){ return sqrt(RR*RR-x*x)-DD; }
vec2 map(vec3 p){ vec3 q=loc(p); float r=length(q.yz); float d=ves(vec2(r,q.x)); if(d>.08) return vec2(d*.9-.02,1.);
 float a=atan(q.y,q.z); vec2 uv=vec2(q.x*30.,a*.5*30.); float peb=smoothstep(.62,.1,cell(uv));
 float sm=min(abs(abs(a)-PI*.5),abs(a))*r; float seam=smoothstep(.02,0.,sm);
 d-= .0065*peb*(1.-seam)*smoothstep(.88,.8,abs(q.x)); d+=.012*seam; d-=.006*smoothstep(.05,.02,sm);
 vec2 res=vec2(d*.75,1.);
 float rr=rad(q.x)+.004; float lc=9.; for(int i=0;i<8;i++){ float x=(float(i)-3.5)*.078; float rz=rad(x)+.014; vec3 k=q-vec3(x+.004*sin(float(i)*3.),0,rz-q.y*q.y*1.1); k.z*=1.3; lc=min(lc,box3(k,vec3(.019,.088,.012),.011)); }
 float lg=box3(vec3(q.x,abs(q.y)-.0,q.z-rr-.004),vec3(.31,.013,.012),.01); lc=min(lc,lg); return U(res,vec2(lc*.75,2.)); }
Mat mat(vec3 p,vec3 n,float id){ vec3 q=loc(p); if(id>1.5){ float w=.5+.5*sin((q.x+q.y)*420.); return Mat(vec3(.84,.81,.74)*(.82+.18*w),.7,0.,.25); }
 float a=atan(q.y,q.z); vec2 uv=vec2(q.x*30.,a*15.); float peb=smoothstep(.7,.15,cell(uv)); float w=fbm(q.xy*4.+a); float wear=fbm(vec2(q.x*9.,a*5.)+9.);
 vec3 c=mix(vec3(.10,.028,.012),vec3(.35,.115,.045),.25+.75*peb)*(.7+.6*w); c=mix(c,vec3(.45,.2,.1),.3*smoothstep(.55,.8,wear)*peb);
 return Mat(c,.34+.2*w,0.,1.2); }` },

  stock: { spp: 400, half: [1.2, .95], size: [760, 602], tex: [2048, 1536], glsl: `
#define TOP .45
#define EPS .003
#define SHADE(d) 1.
float hh(vec2 p){ float c=max(0.,dot(p,normalize(vec2(.9,-.7)))-.72); float c2=max(0.,dot(p,normalize(vec2(-1.,.5)))-.86); return .07+c*c*1.5+c2*c2*1.1+.012*sin(p.x*3.1+p.y*1.3)+.006*fbm(p*4.)-.014*exp(-pow((p.x+.02)*34.,2.)); }
float leaf(vec3 p,vec2 b,float z,float th){ float w=.003*vn(vec2((p.x+p.y)*30.,z*90.)); return max(box2(p.xy,b+w,.004),abs(p.z-z)-th)*.55; }
vec2 map(vec3 p){ vec2 B=vec2(1.,.75); float h=hh(p.xy); vec2 d=vec2(leaf(p,B,h,.004),1.); for(int i=0;i<4;i++){ float f=float(i)+1.; vec3 q=p; q.xy=R(.004*f*(mod(f,2.)*2.-1.))*(q.xy-vec2(.006*f,-.007*f)); d=U(d,vec2(leaf(q,B,mix(h,.012,.22*f)-.0,.005),2.)); } return d; }
Mat mat(vec3 p,vec3 n,float id){ vec3 c=vec3(.80,.77,.70); if(id<1.5&&n.z>.2) c=pow(tx(p.xy/vec2(2.,1.5)+.5).rgb,vec3(1.9))*.92; float f=fbm(p.xy*40.); return Mat(c*(.93+.12*f),.8,0.,.12); }`,
    paint(tex) { const q = tex.getContext('2d'), W = 2048; q.fillStyle = '#ece6d8'; q.fillRect(0, 0, W, 1536); q.fillStyle = q.strokeStyle = '#1d1a17'; q.textAlign = 'center';
      q.font = '900 190px "Times New Roman"'; q.fillText('The Markets', W / 2, 215); q.lineWidth = 4; const line = (y, w = 4) => { q.lineWidth = w; q.beginPath(); q.moveTo(70, y); q.lineTo(W - 70, y); q.stroke(); };
      line(255); q.font = '30px "Times New Roman"'; q.fillText('AUSTIN, TEXAS', W / 2, 296); q.textAlign = 'left'; q.fillText('MORNING EDITION', 74, 296); q.textAlign = 'right'; q.fillText('ONE BISCUIT', W - 74, 296); line(314); line(320, 2);
      q.textAlign = 'left'; q.font = '700 92px "Times New Roman"'; q.fillText('Stocks Climb While', 74, 430); q.fillText('Husky Guards the Desk', 74, 526);
      const words = 'the market opened higher this morning as traders weighed a fresh batch of earnings and the price of dog biscuits held steady into the afternoon analysts said the rally had legs four of them while volume rose across the board and bonds were little changed shares of companies large and small moved up together before easing near the close investors now look to next week for signs that the run can last'.split(' ');
      let k = 0; const col = (x, y, w, h, s = 23) => { q.font = `${s}px "Times New Roman"`; for (let yy = y; yy < y + h; yy += s * 1.16) { let ln = []; while (q.measureText(ln.concat(words[k % words.length]).join(' ')).width < w) ln.push(words[k++ % words.length]); const free = (w - q.measureText(ln.join('')).width) / (ln.length - 1); let xx = x; for (const t of ln) { q.fillText(t, xx, yy); xx += q.measureText(t).width + free; } } };
      q.fillStyle = '#d9d5c8'; q.fillRect(74, 566, 1130, 560); q.strokeStyle = '#a9a496'; q.lineWidth = 2; for (let i = 1; i < 6; i++) { q.beginPath(); q.moveTo(74, 566 + i * 93); q.lineTo(1204, 566 + i * 93); q.stroke(); }
      let y = 1010, pts = []; const rand = (i) => { const v = Math.sin(i * 127.1) * 43758.5; return v - Math.floor(v); }; for (let i = 0; i <= 70; i++) { y += (rand(i) - .585) * 46; pts.push([100 + i * 15.4, Math.max(610, y)]); }
      q.beginPath(); q.moveTo(100, 1126); pts.forEach((p) => q.lineTo(...p)); q.lineTo(pts.at(-1)[0], 1126); q.fillStyle = 'rgba(40,95,70,.28)'; q.fill(); q.beginPath(); pts.forEach((p, i) => q[i ? 'lineTo' : 'moveTo'](...p)); q.strokeStyle = '#1f5b41'; q.lineWidth = 9; q.lineJoin = 'round'; q.stroke();
      q.fillStyle = '#26221e'; q.font = 'italic 25px "Times New Roman"'; q.fillText('Up and to the right: the index over the past year.', 74, 1160); for (let i = 0; i < 3; i++) col(74 + i * 384, 1200, 360, 320);
      q.strokeStyle = '#8d877a'; q.lineWidth = 2; q.beginPath(); q.moveTo(1230, 350); q.lineTo(1230, 1500); q.stroke();
      q.font = '700 52px "Times New Roman"'; q.fillText('Rates Hold; Dog', 1256, 400); q.fillText('Holds Tennis Ball', 1256, 456); col(1256, 500, 350, 1010); col(1632, 500, 346, 460); q.fillStyle = '#26221e'; q.fillRect(1632, 985, 346, 4); q.font = '700 40px "Times New Roman"'; q.fillText('Closing Prices', 1632, 1036); q.font = '25px "Courier New"';
      ['BONE', 'WALK', 'NAPS', 'BALL', 'TRET', 'FETC', 'BARK', 'HOWL', 'SNOW', 'SLED', 'PAWS', 'WOOF', 'TAIL'].forEach((t, i) => { q.fillText(t, 1632, 1080 + i * 34); q.fillText((20 + rand(i + 5) * 300).toFixed(2), 1740, 1080 + i * 34); q.fillText((rand(i + 9) > .3 ? '+' : '-') + (rand(i) * 4).toFixed(2), 1885, 1080 + i * 34); }); } },

  castle: { half: [1, 1.02], size: [540, 551], glsl: wood + `
#define TOP .6
#define EPS .0014
#define SHADE(d) 1.
float tri(vec2 p,float w,float h){ p.x=abs(p.x); vec2 n=normalize(vec2(h,w)); return max(dot(p-vec2(w,0.),n),-p.y); }
vec2 map(vec3 p){ vec2 q=p.xy; float ax=abs(q.x); vec2 d=vec2(9,0);
 float wall=box2(q-vec2(0,-.34),vec2(.44,.44),.01); float cr=min(min(box2(q-vec2(-.33,.13),vec2(.085,.09),.01),box2(q-vec2(0,.13),vec2(.085,.09),.01)),box2(q-vec2(.33,.13),vec2(.085,.09),.01)); wall=min(wall,cr);
 vec2 dq=q-vec2(0,-.78); float door=max(min(box2(dq-vec2(0,.13),vec2(.15,.14),.001),length(dq-vec2(0,.27))-.15),-dq.y-.2);
 d=U(d,vec2(max(ext(wall,p.z-.12,.12,.018),-ext(door,p.z-.24,.05,.004)),1.));
 float tw=box2(vec2(ax-.6,q.y+.17),vec2(.185,.61),.012); float win=min(box2(vec2(ax-.6,q.y-.16),vec2(.05,.075),.05),box2(vec2(ax-.6,q.y+.32),vec2(.05,.075),.05));
 d=U(d,vec2(max(ext(tw,p.z-.16,.16,.02),-ext(win,p.z-.32,.09,.006)),q.x<0.?2.:3.));
 float rf=tri(vec2(ax-.6,q.y-.455),.25,.42)-.0; d=U(d,vec2(ext(rf,p.z-.165,.165,.022),q.x<0.?4.:5.));
 d=U(d,vec2(cap(p,vec3(0,.2,.12),vec3(0,.82,.12),.024),6.));
 vec2 f=q-vec2(.02,.66); float fl=max(max(-f.x,abs(f.y)-.13*(1.-f.x/.34)),f.x-.34); d=U(d,vec2(ext(fl,p.z-.12-.012*sin(f.x*16.),.014,.005)*.8,7.));
 return vec2(d.x*.9,d.y); }
Mat mat(vec3 p,vec3 n,float id){ vec3 A=vec3(.46,.25,.10),B=vec3(.70,.44,.21); float g=fbm(p.xy*6.);
 if(id<1.5){ vec3 c=woodc(p.xyz+vec3(0,.3,0),A,B,1.3); if(p.z<.2&&n.z>.5) c*=vec3(.35,.24,.18); return Mat(c*.95,.42,0.,.7); }
 if(id<3.5){ vec3 c=woodc(vec3(p.y,p.x+id,p.z),A*.93,B*.97,1.2); if(p.z<.27&&n.z>.5) c*=vec3(.3,.2,.15); return Mat(c,.42,0.,.7); }
 if(id<5.5){ float w=smoothstep(.55,.75,fbm(p.xy*13.+id*3.))*smoothstep(.3,.6,1.-n.z); vec3 gr=woodc(p.yxz,vec3(.85),vec3(1.),1.4); return Mat(mix(vec3(.50,.045,.03)*gr,B,w*.8),.3,0.,1.); }
 if(id<6.5) return Mat(woodc(p.yxz,A,B,2.),.5,0.,.5);
 return Mat(vec3(.03,.11,.30)*(.85+.3*g),.55,0.,.5); }` },

  gifts: { spp: 400, half: [1.12, 1.12], size: [600, 600], glsl: `
#define TOP 1.35
#define EPS .0014
#define SHADE(d) 1.
const float BZ=.62;
float loopd(vec3 p,float a,float L,float up,float w){ p.xy=R(a)*p.xy; p.z-=BZ+.03; float tw=.35*sin(a*5.); p.y+=tw*p.z*.4; vec2 q=vec2(p.x-L,p.z-up*(.55+.45*smoothstep(0.,L*1.4,p.x))); q=vec2(q.x/L,q.y/(up*mix(.22,1.,smoothstep(-L,L*.5,q.x)))); float k=length(q); float d=abs(k-1.)*up*.75-.004; float wd=w*mix(.32,1.,smoothstep(0.,L*1.1,p.x))+.004*sin(p.x*20.); return max(d,abs(p.y)-wd); }
float tail(vec3 p,float a,float L){ p.xy=R(a)*p.xy; float h=BZ+.03+.055*pow(sin(p.x*7.),2.)*smoothstep(.1,.3,p.x); float e=L-.10*(1.-abs(p.y)/.1); return max(max(abs(p.z-h)-.004,abs(p.y)-mix(.05,.1,smoothstep(0.,.3,p.x))),max(-p.x,p.x-e)); }
vec2 map(vec3 p){ float wr=.004*fbm(p.xy*5.)+.006*smoothstep(.1,0.,abs(abs(p.x)-abs(p.y)))*smoothstep(.55,.75,max(abs(p.x),abs(p.y)))*vn(p.xy*24.);
 vec2 d=vec2(box3(p-vec3(0,0,BZ*.5),vec3(.74,.74,BZ*.5),.022)-wr,1.); d.x*=.9;
 float cr=min(abs(p.x),abs(p.y)); d=U(d,vec2(max(box3(p-vec3(0,0,BZ*.5),vec3(.752,.752,BZ*.5+.012),.024),cr-.105),2.));
 if(p.z>BZ-.05){ float l=9.; for(int i=0;i<4;i++){ float a=float(i)*PI*.5+.55; l=min(l,loopd(p,a,.235,.12,.105)); } for(int i=0;i<4;i++){ float a=float(i)*PI*.5+1.33; l=min(l,loopd(p-vec3(0,0,.07),a,.175,.13,.09)); }
  l=min(l,loopd(p-vec3(0,0,.13),2.1,.10,.12,.075)); l=min(l,tail(p,-.95,.62)); l=min(l,tail(p,-2.3,.60)); d=U(d,vec2(l*.5,3.)); }
 return d; }
Mat mat(vec3 p,vec3 n,float id){ if(id<1.5){ vec2 g=R(.785)*p.xy*7.; vec2 i=floor(g),f=fract(g)-.5; float dt=smoothstep(.14,.11,length(f)); float fi=vn(p.xy*120.); if(dt>.5) return Mat(vec3(.95,.70,.34),.28,1.,1.); return Mat(vec3(.36,.018,.035)*(.92+.16*fi),.26,0.,1.1); }
 float w=sin((p.x*.7+p.y)*900.)*.5+.5; vec3 c=vec3(.80,.68,.47); return Mat(c*(.93+.07*w),.30,.22,1.4); }` },

  name: { half: [3.25, .72], size: [1500, 332], sdf: [2600, 576], glsl: `
#define TOP .3
#define EPS .0022
#define SHADE(d) dot(env(d),vec3(.33))
vec2 map(vec3 p){ float s=hx(p.xy/(2.*uHalf)+.5); return vec2(ext(s,p.z-.06,.06,.052)*.85,1.); }
Mat mat(vec3 p,vec3 n,float id){ float br=vn(p.xy*vec2(9.,420.))*.6+vn(p.xy*vec2(3.,150.))*.4; float sm=fbm(p.xy*3.); return Mat(vec3(1.,.70,.33)*(.86+.1*br+.08*sm),.2+.16*br+.1*sm,1.,1.); }`,
    paint(tex, W, relief) { const q = relief.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, relief.width, relief.height); q.fillStyle = '#fff'; q.textAlign = 'center'; q.textBaseline = 'alphabetic'; q.font = '800 470px "Plus Jakarta Sans"'; q.letterSpacing = '-14px'; q.fillText('Palmer Gill', relief.width / 2, relief.height * .775); } },
};
