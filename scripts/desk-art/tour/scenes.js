// The places the homepage scrolls through, each its own view: a map from above, a ball at ground level, a table from straight
// overhead, a far skyline, a coin close up, a bright room. A place has a camera (wide and tall), things that stay put
// (layer 0) and things that come in (layers 1..n, each a flat card on the page, at about the given point).
const objects = require('../objects.js');
const suits = { S: 'M0-50C18-22 58 2 50 32C42 54 16 50 7 32C8 46 14 56 24 62H-24C-14 56-8 46-7 32C-16 50-42 54-50 32C-58 2-18-22 0-50Z', H: 'M0 56C-20 26-56 6-52-24C-48-52-12-54 0-24C12-54 48-52 52-24C56 6 20 26 0 56Z' };
const wood = `
vec3 planks(vec2 p,vec3 a,vec3 b,float w){ float i=floor(p.y/w); p.x+=h21(vec2(i,1.))*3.; float L=w*9.,j=floor(p.x/L),t=h21(vec2(i,j)); float g=vn(vec2(p.x*2.+t*30.,p.y*8./w))*.5+vn(vec2(p.x*9.,p.y*34./w+t*9.))*.5; vec2 f=abs(vec2(fract(p.x/L)*L,fract(p.y/w)*w)); return mix(a,b,g)*(.7+.5*t)*(.35+.65*smoothstep(0.,w*.05,min(f.x,min(f.y,w-f.y)))); }`;
module.exports = {
  castle: { lens: .03, exposure: .80,
    wide: { cam: [7.5, 13.5, 12.5], look: [-.9, 0, -.5], win: [0, .035, .40] }, tall: { cam: [5.5, 17, 15], look: [.2, 0, -.2], win: [0, -.06, .52] },
    layers: [{ at: [1.9, .6, 4.6] }, { at: [-2.2, .6, 1.6] }, { at: [2.3, .6, -1.2] }],
    glsl: `
#define EPS .002
#define FAR 60.
#define NL 2
vec4 LP(int i){ return i==0?vec4(-26.,34.,16.,1.6):vec4(20.,26.,22.,6.); }
vec3 LC(int i){ return i==0?vec3(1.,.86,.62)*7600.:vec3(.55,.72,1.)*700.; }
float way(float z){ return 2.7*sin(z*.85+.35)*smoothstep(-4.4,-2.2,z); }
float path(vec3 p){ return (abs(p.x-way(p.z))-.62)*.62+max(-p.z-4.4,0.); }
float pond(vec2 p){ p-=vec2(-6.4,1.6); return length(p*vec2(.8,1.))-1.9-.35*sin(atan(p.y,p.x)*3.+1.); }
float ground(vec2 p){ return .10*sin(p.x*.5+1.)*sin(p.y*.4)-.45*smoothstep(.25,-.45,pond(p)); }
float arch(vec2 p,float w,float s){ return p.y>s?length(p-vec2(0.,s))-w:max(abs(p.x)-w,-p.y-1.); }
float cren(float a,float w){ return abs(fract(a/w)-.5)*w-w*.27; }
vec2 zombie(vec3 p,vec3 c,float a,float s,float leg){ p-=c; p.xz=R(a)*p.xz; p/=s; if(length(p-vec3(0,.6,-.1))>1.1) return vec2((length(p-vec3(0,.6,-.1))-.95)*s,20.); vec3 h=p; h.xy=R(.10)*h.xy;
  float t=cone(h,vec3(0,.52,0),vec3(0,.86,-.03),.165,.145); vec2 d=vec2(t,20.); d=U(d,vec2(smin(length((h-vec3(.02,1.17,-.07))*vec3(1.,.92,1.))-.185,cap(h,vec3(0,.95,-.03),vec3(0,1.05,-.05),.07),.05),21.));
  d=U(d,vec2(min(cap(h,vec3(-.19,.86,-.04),vec3(-.17,.84,-.56),.062),cap(h,vec3(.19,.86,-.04),vec3(.18,.74,-.52),.062)),21.)); d=U(d,vec2(min(cap(h,vec3(-.20,.87,-.02),vec3(-.185,.85,-.24),.080),cap(h,vec3(.20,.87,-.02),vec3(.19,.80,-.24),.080)),20.));
  d=U(d,vec2(min(cap(p,vec3(-.09,.45,0),vec3(-.10,.09,-leg),.078),cap(p,vec3(.09,.45,0),vec3(.10,.09,leg),.078)),22.)); d=U(d,vec2(min(bx(p-vec3(-.10,.045,-leg-.04),vec3(.07,.045,.12),.035),bx(p-vec3(.10,.045,leg-.04),vec3(.07,.045,.12),.035)),23.));
  float hr=length((h-vec3(.02,1.175,-.065))*vec3(1.,.92,1.))-.198-.022*vn3(h*26.); hr=max(hr,(1.215-h.y+.5*(h.z+.07)*-1.)*.8); d=U(d,vec2(hr*.8,24.)); return vec2(d.x*s,d.y); }
vec2 tower(vec3 p,float h,float r){ float a=atan(p.z,p.x)*r; vec3 q=p-vec3(0,h*.5,0); float d=cyl(q,r,h*.5,.02); float c=cyl(p-vec3(0,h+.02,0),r+.10,.16,.02); vec2 o=vec2(min(d,c),10.);
  float w=max(b2(vec2(abs(a-1.57*r),p.y-h*.70),vec2(.10,.17),.10),-p.z); o.x=max(o.x,-max(w,r-.12-length(p.xz))); if(w<.02&&p.z>0.) o=U(o,vec2(cyl(q,r-.13,h*.45,.01),14.)); o=U(o,vec2(roof(p-vec3(0,h+.17,0),r+.24,1.55)*.9,11.)); return o; }
float flag(vec3 p){ p.z-=.05*sin(p.x*9.); return max(abs(p.z)-.012,max(max(-p.x,p.x-.62),abs(p.y)-.21*(1.-p.x/.72)))*.7; }
vec2 gun(vec3 p,float a){ float b=cyl(p-vec3(0,.8,0),.75,1.,0.); if(b>.3) return vec2(b,10.5); vec2 d=vec2(cyl(p-vec3(0,.45,0),.50,.45,.03),10.5); d=U(d,vec2(max(cyl(p-vec3(0,.98,0),.58,.12,.02),-cyl(p-vec3(0,1.08,0),.46,.10,.01)),12.)); float an=atan(p.z,p.x)*.58; d.x=max(d.x,-max(.98-p.y,.09-abs(fract(an/.30)-.5)*.30)*1.); vec3 q=p-vec3(0,1.12,0); q.xz=R(a)*q.xz; d=U(d,vec2(max(cone(q,vec3(-.25,0,0),vec3(.72,.10,0),.19,.13),-cap(q,vec3(.6,.08,0),vec3(1.,.14,0),.08)),19.)); return d; }
float pine(vec3 p,float s){ p/=s; float f0=cap(p,vec3(0,.6,0),vec3(0,2.4,0),1.0); if(f0>.3) return f0*s; float d=9.; for(int i=0;i<4;i++){ float f=float(i); vec3 q=p-vec3(0,.45+f*.52,0); float a=atan(q.z,q.x); d=min(d,roof(q,.80-f*.16+.05*sin(a*9.+f*2.),.95)-.04*vn3(q*9.)); } return min(d*.7,cyl(p-vec3(0,.2,0),.10,.4,.02))*s; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ float g=p.y-ground(p.xz); if(g<.3) g-=.035*vn(p.xz*22.)*smoothstep(-.05,.12,path(p))+.02*vn(p.xz*5.); d=U(d,vec2(g*.75,1.)); if(path(p)<.4&&p.z>-4.4){ vec2 k=p.xz*vec2(2.6,2.1); k.x+=.5*mod(floor(k.y),2.); vec2 c=floor(k); vec3 s=vec3((fract(k)-.5)/vec2(2.6,2.1),p.y-ground(p.xz)); s.xy+=.05*(vec2(h21(c),h21(c+4.))-.5); if(path(vec3((c.x+.5-.5*mod(c.y,2.))/2.6,0.,(c.y+.5)/2.1))<-.06) d=U(d,vec2(bx(s,vec3(.145,.185,.035),.035)*.8,2.)); }
  d=U(d,vec2(p.y+.20,3.)); vec3 P=p; p.z+=4.6;
  // the castle: the toy from the shelf, grown up
  float far=bx(p-vec3(0,3.5,-1.),vec3(3.6,3.7,2.),0.); if(far>.4) d=U(d,vec2(far,10.)); else {
  float wall=bx(p-vec3(0,1.35,0),vec3(1.95,1.35,.30),.02); wall=min(wall,max(bx(p-vec3(0,2.86,0),vec3(1.95,.20,.30),.02),cren(p.x+.1,.56))); float ar=arch(p.xy,.95,1.15); wall=max(wall,-ar); d=U(d,vec2(wall,10.));
  float a=atan(p.x,p.y-1.15); float jo=p.y>1.15?abs(fract(a/.314)-.5)*.314*.95-.012:abs(fract(p.y/.31+.29)-.5)*.31-.012; float vs=max(max(ext(ar-.24,p.z-.31,.09,.015),-ar),-p.y); d=U(d,vec2(max(vs,-min(max(-jo,vs+.02),1.)*0.),jo<.004?13.:12.));
  vec3 m=vec3(abs(p.x),p.yz); d=U(d,tower(m-vec3(2.55,0,.05),3.15,.72)); d=U(d,tower(p-vec3(0,0,-2.1),4.35,.85)); d=U(d,vec2(bx(p-vec3(0,1.6,-2.2),vec3(2.4,1.7,.6),.02),10.));
  d=U(d,vec2(cap(p,vec3(0,5.9,-2.1),vec3(0,7.0,-2.1),.025),15.)); d=U(d,vec2(flag(p-vec3(.03,6.72,-2.1)),16.));
  // torches by the gate
  d=U(d,vec2(cap(m,vec3(1.38,1.28,.36),vec3(1.38,1.56,.52),.035),15.)); vec3 f=m-vec3(1.38,1.70,.53); d=U(d,vec2((length(f*vec3(1.5,.85,1.5))-.10-.02*sin(f.y*30.))*.55,17.)); }
  p=P; d=U(d,gun(p-vec3(-.35,0,3.0),2.2)); d=U(d,gun(p-vec3(.55,0,-.35),-.6)); d=U(d,gun(p-vec3(4.9,0,1.9),.9));
  { vec2 c=vec2(2.05),i=floor(p.xz/c); if(p.y<4.4) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 j=i+vec2(x,y); vec2 q=(j+.5+.55*(vec2(h21(j+2.),h21(j+9.))-.5))*c; float clear=min(path(vec3(q.x,0,q.y))-.75,min(pond(q)-.8,min(bx(vec3(q.x,0,q.y+5.2),vec3(3.9,1.,3.),0.),min(length(q-vec2(-.35,3.))-1.4,min(length(q-vec2(.55,-.35))-1.4,length(q-vec2(4.9,1.9))-1.4))))); float dist=length(p.xz-q)-.95; if(clear>0.&&h21(j+20.)>.38) d=U(d,vec2(pine(p-vec3(q.x,ground(q)-.05,q.y),.72+.42*h21(j+5.)),18.)); else d.x=min(d.x,max(dist,.55)); } else d.x=min(d.x,max(p.y-4.0,.3)); } }
 if(on(1)) d=U(d,zombie(p,vec3(way(4.7),.03,4.7),.55,1.15,.16));
 if(on(2)) d=U(d,zombie(p,vec3(way(1.5),.03,1.5),-.75,1.15,-.17));
 if(on(3)) d=U(d,zombie(p,vec3(way(-1.55),.03,-1.55),.7,1.15,.12));
 return d; }
vec3 env(vec3 d){ return mix(vec3(.55,.60,.55),vec3(.34,.56,.95),smoothstep(-.1,.7,d.y))*.85; } vec3 bg(vec3 d){ return env(d); }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ float k=smoothstep(-.12,.12,path(p)+.25*(vn(p.xz*4.)-.5)); vec3 gr=mix(vec3(.085,.20,.045),vec3(.22,.36,.075),vn(p.xz*18.)*.5+fbm(p.xz*1.1)*.6); gr=mix(gr,vec3(.55,.45,.24),smoothstep(.35,.05,pond(p.xz))); { vec2 fc=floor(p.xz*3.1); float fh=h21(fc+3.); vec2 fq=fract(p.xz*3.1)-.5-.6*(vec2(h21(fc),h21(fc+7.))-.5); if(fh>.80&&pond(p.xz)>.5) gr=mix(gr,fh>.93?vec3(.90,.30,.25):vec3(.92,.86,.55),smoothstep(.13,.08,length(fq))); } return Mat(mix(vec3(.42,.30,.18)*(.7+.6*fbm(p.xz*6.)),gr,k),.9,0.,.05,Z); }
 if(i==3) return Mat(vec3(.05,.26,.34),.08+.1*vn(p.xz*3.),0.,1.6,Z); if(i==19) return Mat(vec3(.95,.62,.26),.25,1.,1.,Z);
 if(i==2) return Mat(vec3(.52,.48,.43)*(.6+.6*fbm(p.xz*5.)),.7,0.,.3,Z);
 if(i==10){ if(id<10.4) p.z+=4.6; vec2 q=abs(n.z)>.55||abs(p.x)<1.9?p.xy:vec2(atan(p.z,abs(p.x)-2.55)*.72,p.y); float row=floor(q.y/.24); vec2 k=vec2(q.x/.46+.5*mod(row,2.),q.y/.24); vec2 c=floor(k),f=abs(fract(k)-.5); float mo=smoothstep(.43,.49,max(f.x+.03,f.y)); vec3 s=mix(vec3(.52,.38,.23),vec3(.66,.50,.32),h21(c+7.))*(.78+.4*fbm(q*7.)); return Mat(mix(s,s*.45,mo),.8,0.,.2,Z); }
 if(i==11){ p.z+=4.6; float r=length(p.xz-vec2(p.z<-1.?0.:sign(p.x)*2.55,p.z<-1.?-2.1:.05)); float s=smoothstep(.0,.16,fract(p.y/.17)); return Mat(vec3(.52,.055,.035)*(.45+.55*s)*(.8+.4*vn3(p*8.)),.45,0.,.7,Z); }
 if(i==12||i==13) return Mat(vec3(.50,.45,.40)*(i==13?.35:1.)*(.75+.45*fbm(p.xy*6.)),.7,0.,.3,Z);
 if(i==14) return Mat(vec3(.1),.9,0.,0.,vec3(1.,.55,.18)*2.4); if(i==15) return Mat(vec3(.16,.09,.05),.6,0.,.3,Z); if(i==16) return Mat(vec3(.04,.13,.42),.7,0.,.2,Z); if(i==17) return Mat(vec3(1,.6,.2),.9,0.,0.,mix(vec3(1.,.75,.28)*6.,vec3(1.,.30,.06)*3.,smoothstep(1.66,1.84,p.y)));
 if(i==18) return Mat(mix(vec3(.030,.115,.055),vec3(.075,.22,.085),vn3(p*8.)),.8,0.,.15,Z);
 if(i==20) return Mat(mix(vec3(.21,.13,.26),vec3(.12,.075,.15),smoothstep(.4,.7,vn3(p*9.))),.9,0.,.05,Z); if(i==21) return Mat(mix(vec3(.25,.47,.17),vec3(.17,.36,.14),vn3(p*11.)),.55,0.,.4,Z); if(i==22) return Mat(vec3(.10,.12,.17),.9,0.,.05,Z); if(i==23) return Mat(vec3(.05,.035,.03),.5,0.,.5,Z); if(i==24) return Mat(vec3(.045,.05,.035),.8,0.,.2,Z);
 return Mat(vec3(.5),.8,0.,0.,Z); }` },

  stadium: { lens: .017, exposure: .78,
    wide: { cam: [.30, .30, 6.95], look: [.85, 1.18, 0], win: [0, 0, .36], focus: [1.05, .4, 4.95] }, tall: { cam: [.35, .30, 7.6], look: [.52, 1.35, 0], win: [0, .03, .60], focus: [.8, .4, 4.9] },
    layers: [{ at: [1.1, .4, 4.95], tall: [.8, .4, 4.9] }],
    glsl: `
#define EPS .0025
#define FAR 90.
#define NL 4
vec4 LP(int i){ return i<2?vec4(i==0?-11.:11.,11.2,-7.5,.9):i==2?vec4(-9.,13.,15.,1.):vec4(10.,13.,15.,1.); }
vec3 LC(int i){ return vec3(.92,.97,1.)*(i<2?620.:520.); }
float lampX(){ return uTall==1?6.6:11.; }
const float RR=1.0742,DD=.5542;
float ves(vec2 p){ p=abs(p); float b=sqrt(RR*RR-DD*DD); return ((p.y-b)*DD>p.x*b)?length(p-vec2(0.,b)):length(p-vec2(-DD,0.))-RR; }
vec3 bl(vec3 p){ p-=uTall==1?vec3(.80,.37,4.9):vec3(1.12,.37,4.95); p/=.46; p.xy=R(-.5)*p.xy; p.yz=R(-.25)*p.yz; return p; }
float rad(float x){ return sqrt(RR*RR-x*x)-DD; }
vec2 football(vec3 p){ vec3 q=bl(p); float r=length(q.yz); float d=ves(vec2(r,q.x)); if(d>.12) return vec2((d*.9-.03)*.46,30.); float a=atan(q.y,q.z); vec2 uv=vec2(q.x*26.,a*13.); vec2 f=fract(uv)-.5; float peb=smoothstep(.5,.1,length(f)); float sm=min(abs(abs(a)-PI*.5),abs(a))*r,seam=smoothstep(.02,0.,sm); d-=.006*peb*(1.-seam); d+=.012*seam; vec2 o=vec2(d*.75,30.);
 float rr=rad(q.x)+.004,lc=9.; for(int i=0;i<8;i++){ float x=(float(i)-3.5)*.078; vec3 k=q-vec3(x,0,rad(x)+.014-q.y*q.y*1.1); k.z*=1.3; lc=min(lc,bx(k,vec3(.019,.088,.012),.011)); } lc=min(lc,bx(vec3(q.x,q.y,q.z-rr-.004),vec3(.31,.013,.012),.01)); o=U(o,vec2(lc*.75,31.)); return vec2(o.x*.46,o.y); }
// seats climb in rows; a spectator is a head and a coat
vec2 stand(vec3 p,vec2 q,float along){ // q.x: how far back, q.y: up
 float st=.62,ri=.40; float i=clamp(floor(q.x/st),0.,17.); vec2 d=vec2(9,40); for(int k=-1;k<=1;k++){ float j=clamp(i+float(k),0.,17.); d.x=min(d.x,b2(q-vec2(j*st+6.31,(j+1.)*ri-4.),vec2(6.31,4.),.0)); }
 if(q.x>-.4&&q.x<11.5){ for(int k=0;k<=1;k++){ float j=clamp(i+float(k),0.,17.); float c=floor(along/.44); if(h21(vec2(c,j+along*0.))>.12&&mod(c,26.)>1.5){ vec3 r=vec3(along-(c+.5)*.44+.10*(h21(vec2(c,j+5.))-.5),q.y-(j+1.)*ri-.10*h21(vec2(c,j+9.)),q.x-(j+.45)*st); float pe=min(length((r-vec3(0,.17,0))*vec3(1.,.75,1.2))-.155,length(r-vec3(0,.40,0))-.092); d=U(d,vec2(pe*.8,length(r-vec3(0,.40,0))<.10?42.:41.)); } } } return d; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ float g=p.y; if(g<.2&&p.z>1.){ float bl=0.; for(int k=0;k<3;k++){ vec2 q=(R(float(k)*1.1)*p.xz+.013*sin(p.y*40.+float(k)))*(46.+7.*float(k)); vec2 c=floor(q),f=fract(q)-.5; float hh=.045+.06*h21(c+float(k)*9.); bl=max(bl,hh*(1.-smoothstep(.0,.46,length(f+.35*(vec2(h21(c+1.),h21(c+6.))-.5))))); } g-=bl; g*=.34; } d=U(d,vec2(g*.8,1.));
  float w=uTall==1?8.2:9.2; d=U(d,stand(p,vec2(-p.z-10.,p.y-1.1),p.x)); vec3 m=vec3(abs(p.x),p.yz); vec2 s=stand(m,vec2(m.x-w,p.y-1.1),p.z+50.); d=U(d,vec2(s.x,s.y)); d=U(d,vec2(min(bx(p-vec3(0,.55,-10.),vec3(30.,.65,.10),.02),bx(m-vec3(w,.55,0),vec3(.10,.65,30.),.02)),43.));
  d=U(d,vec2(bx(p-vec3(0,5.55,-9.4),vec3(4.62,2.77,.36),.06),44.)); if(abs(p.x)<4.3&&abs(p.y-5.55)<2.45) d=U(d,vec2(bx(p-vec3(0,5.55,-9.06),vec3(4.3,2.45,.04),.0),45.)); d=U(d,vec2(bx(p-vec3(0,8.62,-9.35),vec3(2.6,.32,.2),.04),46.)); d=U(d,vec2(min(cap(m,vec3(3.2,0,-9.7),vec3(3.2,4.,-9.7),.16),9.),44.));
  vec3 l=m-vec3(lampX(),0,-9.6); d=U(d,vec2(cap(l,vec3(0),vec3(0,10.4,0),.13),44.)); l.y-=11.1; d=U(d,vec2(bx(l,vec3(1.35,.85,.10),.04),44.)); vec2 c=vec2(.52); vec2 k=clamp(floor(l.xy/c+.5),vec2(-2.,-1.),vec2(2.,1.)); d=U(d,vec2(length((l-vec3(k*c,.14))*vec3(1,1,1.6))-.19,47.)); }
 if(on(0)){ vec3 m=vec3(abs(p.x),p.yz)-vec3(0,0,-2.6); d=U(d,vec2(min(min(cap(m,vec3(0,2.35,0),vec3(3.15,2.35,0),.085),cap(m,vec3(3.15,2.35,0),vec3(3.15,uTall==1?9.:7.9,0),.07)),cap(m,vec3(0,.0,-.0),vec3(0,2.35,0),.12)),50.)); d=U(d,vec2(cyl(m-vec3(0,.85,0),.24,.85,.06),51.)); }
 if(on(1)) d=U(d,football(p)); if(on(0)){ vec3 t=p-(uTall==1?vec3(.78,.0,4.9):vec3(1.10,.0,4.95)); d=U(d,vec2(cyl(t-vec3(0,.05,0),.13-.5*t.y,.05,.01)*.8,52.)); }
 return d; }
vec3 env(vec3 d){ return vec3(.020,.032,.065)*(1.+d.y)+vec3(.05,.06,.07); }
vec3 bg(vec3 d){ vec2 q=d.xy/-d.z; vec3 c=mix(vec3(.045,.065,.14),vec3(.008,.014,.045),smoothstep(.15,.7,q.y)); return c+vec3(.10,.13,.17)*fbm(q*4.)*smoothstep(.6,.1,q.y); }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ float s=step(.5,fract(p.z/4.8)); vec3 c=mix(vec3(.050,.165,.040),vec3(.085,.235,.055),s)*(.65+.6*vn(p.xz*vec2(50.,20.))); float ln=0.; float z=p.z+3.4; ln=max(ln,smoothstep(.10,.06,abs(fract(z/2.4+.5)-.5)*2.4)*step(-.2,z)); float x=abs(p.x); ln=max(ln,smoothstep(.07,.04,abs(abs(x-1.9)))*smoothstep(.07,.04,abs(fract(z/.48+.5)-.5)*.48)*step(0.,z)*.9); float w=uTall==1?6.4:7.3; ln*=step(x,w); ln=max(ln,smoothstep(.16,.12,abs(x-w))); if(z<0.&&z>-3.6&&x<w){ c=vec3(.42,.12,.045)*(.7+.5*vn(p.xz*30.)); float dg=smoothstep(.06,.03,abs(fract((p.x+p.z)*.5)-.5)*2.); c=mix(c,vec3(.75),dg*.55); } ln*=.72+.35*vn(p.xz*24.); return Mat(mix(c,vec3(.78,.80,.76),min(ln,1.)),.85,0.,.12,Z); }
 if(i==30){ vec3 q=bl(p); float w=fbm(q.xy*4.); vec3 c=vec3(.36,.115,.045)*(.7+.6*w); c=mix(c,vec3(.80,.78,.72),smoothstep(.015,.0,abs(abs(q.x)-.60)-.035)); return Mat(c,.36+.2*w,0.,1.1,Z); } if(i==31) return Mat(vec3(.84,.81,.74),.7,0.,.25,Z);
 if(i==40) return Mat(vec3(.12,.13,.15),.8,0.,.2,Z);
 if(i==41||i==42){ vec2 c=floor(p.xz*2.3+p.y); float h=h21(c+31.); if(i==42) return Mat(mix(vec3(.55,.36,.25),vec3(.16,.09,.06),step(.55,h)),.8,0.,.1,Z); vec3 k=h<.38?vec3(.46,.12,.045):h<.62?vec3(.62,.58,.50):h<.78?vec3(.07,.13,.26):h<.90?vec3(.11,.11,.12):vec3(.50,.35,.08); return Mat(k*.8,.9,0.,.05,Z); }
 if(i==43){ float t=step(.80,p.y); return Mat(mix(vec3(.05,.09,.18),vec3(.55),t),.5,0.,.5,Z); } if(i==44) return Mat(vec3(.06,.065,.075),.5,0.,.5,Z); if(i==45) return Mat(vec3(.02),.4,0.,.4,tx(vec2(p.x/8.6+.5,(p.y-5.55)/4.9*.5+.35)).rgb*vec3(1.,.62,.14)*1.7+vec3(.01,.015,.03));
 if(i==46){ vec4 t=tx(vec2(p.x/5.2+.5,(p.y-8.62)/.64*.125+.9375)); return Mat(vec3(.03),.5,0.,.4,p.z>-9.2?t.rgb*vec3(1.,.50,.08)*2.2:Z); } if(i==47) return Mat(vec3(1),.5,0.,0.,vec3(.93,.98,1.)*8.);
 if(i==50) return Mat(vec3(.80,.52,.03),.35,0.,.9,Z); if(i==51) return Mat(vec3(.06,.10,.22),.7,0.,.3,Z); if(i==52) return Mat(vec3(.60,.10,.04),.5,0.,.5,Z);
 return Mat(vec3(.5),.8,0.,0.,Z); }`,
    paint: (tex) => { const q = tex.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, 2048, 2048); q.fillStyle = '#fff'; q.font = '800 150px "Plus Jakarta Sans"'; q.letterSpacing = '26px'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('HOME OF THE HUSKY', 1036, 134); q.font = '800 330px "Plus Jakarta Sans"'; q.letterSpacing = '0px'; q.fillText('4TH & 1', 1024, 1160); q.font = '800 170px "Plus Jakarta Sans"'; q.fillText('DOGS 24   CATS 21', 1024, 1520); } },

  casino: { lens: .02, exposure: .80, suits,
    wide: { cam: [0, 7.4, 0], look: [0, 0, 0], up: [0, 0, -1], win: [0, 0, .36] }, tall: { cam: [0, 7.8, 0], look: [0, 0, 0], up: [.0, 0, -1], win: [0, 0, .60] },
    layers: [0, 1, 2, 3, 4].map(() => ({ at: [0, .05, 0] })).concat({ at: [0, .3, 0] }),
    glsl: `
#define EPS .0011
#define FAR 40.
#define NL 2
vec4 LP(int i){ return i==0?vec4(-3.4,4.2,-3.6,.35):vec4(5.,6.5,3.5,1.2); }
vec3 LC(int i){ return i==0?vec3(1.,.80,.55)*105.:vec3(1.,.62,.45)*42.; }
const vec2 CD=vec2(.62,.88);
// a flush, fanned: each card turns about a point below the hand
vec3 crd(vec3 p,int k){ vec3 c=uTall==1?vec3(-.05,0,.55):vec3(1.55,0,1.46); float a=(float(k)-2.)*.215; p-=c; p.xz-=vec2(0,1.9); p.xz=R(a+(uTall==1?.0:.10))*p.xz; p.xz+=vec2(0,2.45); p.y-=.012+.014*float(k)+.010*p.x*p.x; return vec3(p.x,-p.z,p.y); }
float card(vec3 p){ return ext(b2(p.xy,CD,.07),p.z,.006,.003)*.85; }
vec4 stack(int i){ if(uTall==1) return i==0?vec4(-1.55,-3.0,7.,0.):i==1?vec4(-.90,-3.35,4.,1.):i==2?vec4(-1.35,-2.32,3.,3.):i==3?vec4(1.75,-3.1,9.,2.):vec4(1.55,-1.75,1.,0.); return i==0?vec4(-.55,-1.75,8.,0.):i==1?vec4(.12,-2.02,5.,1.):i==2?vec4(-.02,-1.32,3.,3.):i==3?vec4(3.75,-1.55,10.,2.):vec4(3.35,-.92,1.,0.); }
float chips(vec3 p,float n,float s){ if(length(p.xz)>.46) return length(p.xz)-.38; float i=clamp(floor(p.y/.085),0.,n-1.); float d=9.; for(int k=-1;k<=1;k++){ float j=clamp(i+float(k),0.,n-1.); vec3 q=p-vec3(.022*sin(j*2.7+s),j*.085+.0425,.022*cos(j*1.9+s)); d=min(d,cyl(q,.33,.0405,.012)); } return d; }
float die(vec3 q){ float d=max(bx(q,vec3(.19),.024),length(q)-.292); vec3 a=abs(q); vec3 u=q; if(a.y>a.x&&a.y>a.z) u=q.xzy; else if(a.x>a.z) u=q.zyx; float e=min(length(vec3(abs(u.xy)-.088,abs(u.z)-.212)),a.z>a.x&&a.z>a.y?length(vec3(u.xy,abs(u.z)-.212)):9.); return max(d,.044-e); }
vec3 d1(vec3 p){ p-=uTall==1?vec3(.35,.19,-2.75):vec3(1.55,.19,-1.72); p.xz=R(.5)*p.xz; return p; } vec3 d2(vec3 p){ p-=uTall==1?vec3(.72,.19,-2.2):vec3(2.12,.19,-1.38); p.xz=R(-.25)*p.xz; return p; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ d=U(d,vec2(p.y-.0008*vn(p.xz*160.),1.)); for(int i=0;i<5;i++){ vec4 s=stack(i); d=U(d,vec2(chips(p-vec3(s.x,0,s.y),s.z,s.w),10.+s.w)); }
  vec3 b=p-(uTall==1?vec3(1.65,.03,-.95):vec3(-.95,.03,-.55)); d=U(d,vec2(cyl(b,.24,.03,.015),9.)); }
 for(int k=0;k<5;k++) if(on(k+1)) d=U(d,vec2(card(crd(p,k)),20.+float(k)));
 if(on(6)) d=U(d,vec2(min(die(d1(p)),die(d2(p))),8.));
 return d; }
vec3 env(vec3 d){ return vec3(.075,.045,.040)+vec3(.30,.20,.13)*smoothstep(.5,1.,d.y); } vec3 bg(vec3 d){ return env(d); }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ vec3 c=vec3(.235,.014,.026)*(.75+.5*vn(p.xz*140.))*(.9+.25*fbm(p.xz*3.)); vec2 q=uTall==1?p.xz-vec2(0,-5.2):p.xz-vec2(1.5,-6.4); float r=length(q),R0=uTall==1?5.35:6.05; float ln=max(smoothstep(.022,.012,abs(r-R0)),smoothstep(.022,.012,abs(r-R0-.52))); float a=atan(q.x,q.y)*R0/3.1+.5; if(a>0.&&a<1.&&r>R0&&r<R0+.52) ln=max(ln,tx(vec2(a,.25-(r-R0)/.52*.125)).r); return Mat(mix(c,vec3(.80,.55,.24),ln*.85),.95,0.,.04,Z); }
 if(i==8){ vec3 q=length(d1(p))<length(d2(p))?d1(p):d2(p); vec3 a=abs(q); float e=max(a.x,max(a.y,a.z)); return Mat(e<.183?vec3(.05,.045,.045):vec3(.86,.82,.74),.14,0.,1.2,Z); }
 if(i==9) return Mat(n.y>.7&&abs(length(p.xz-(uTall==1?vec2(1.65,-.95):vec2(-.95,-.55)))-.19)<.012?vec3(.1):vec3(.90,.87,.80),.25,0.,1.,Z);
 if(i>=20){ int k=i-20; vec3 q=crd(p,k); vec2 uv=q.xy/CD*.5+.5; vec3 c=q.z>.002?tx(vec2((clamp(uv.x,.01,.99)+float(k))*.2,uv.y*.5+.5)).rgb:vec3(.9); return Mat(c*c*.92,.24,0.,.9,Z); }
 { int k=i-10; vec2 c=vec2(9); for(int j=0;j<5;j++){ vec4 s=stack(j); if(length(p.xz-s.xy)<length(c)) c=p.xz-s.xy; } float r=length(c),j=floor(p.y/.085),a=atan(c.y,c.x)+j*1.7; vec3 b=k==0?vec3(.56,.40,.10):k==1?vec3(.025,.075,.24):k==2?vec3(.020,.20,.09):vec3(.025,.025,.03); float sp=smoothstep(.02,-.02,abs(fract(a/(2.*PI)*6.)-.5)-.17); vec3 m=mix(b,vec3(.86,.83,.76),sp*step(.23,r)); if(n.y>.7) m=r<.20?mix(vec3(.86,.80,.66),b,smoothstep(.008,.0,abs(r-.155)-.006)):r<.23?b*.5:m; return Mat(m,.36,0.,.8,Z); } }`,
    paint: (tex, S) => { const q = tex.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, 2048, 2048); q.textAlign = 'center'; q.textBaseline = 'middle';
      ['10', 'J', 'Q', 'K', 'A'].forEach((n, i) => { const w = 409.6; q.save(); q.translate(i * w, 0); q.fillStyle = '#fbf9f3'; q.fillRect(0, 0, w + 1, 1024); q.scale(w / 700, 1024 / 1000); q.translate(350, 500); const P = new Path2D(S.S); q.fillStyle = '#15130f';
        for (const f of [0, 1]) { q.save(); q.rotate(f * Math.PI); q.font = '700 128px Georgia'; q.fillText(n, -268, -400, 130); q.translate(-268, -285); q.scale(.78, .78); q.fill(P); q.restore(); }
        if (n === 'A') { q.scale(2.7, 2.7); q.fill(P); } else if (n === '10') for (const [x, y] of [[-1, -3], [1, -3], [-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 3], [1, 3], [0, -2], [0, 2]]) { q.save(); q.translate(x * 105, y * 112); q.scale(y > 0 ? -.95 : .95, y > 0 ? -.95 : .95); q.fill(P); q.restore(); } else { q.strokeStyle = '#b48a3c'; q.lineWidth = 8; q.strokeRect(-175, -330, 350, 660); q.font = '700 400px Georgia'; q.fillText(n, 0, 10); q.save(); q.translate(0, -245); q.fill(P); q.restore(); q.save(); q.translate(0, 255); q.scale(-1, -1); q.fill(P); q.restore(); } q.restore(); });
      q.fillStyle = '#fff'; q.font = '800 150px "Plus Jakarta Sans"'; q.letterSpacing = '30px'; q.fillText('BLACKJACK PAYS 3 TO 2', 1024, 1664, 1990); } },
  skyline: { lens: .01, exposure: .62,
    wide: { cam: [-3.2, 3.4, 21], look: [-3.2, 3.4, 0], win: [0, .17, .34] }, tall: { cam: [0, 3.0, 20], look: [0, 3.0, 0], win: [0, .12, .50] },
    layers: [{ at: [0, 3, -5] }, { at: [0, 3, 0] }],
    glsl: `
#define EPS .003
#define FAR 90.
#define NL 3
vec4 LP(int i){ return i==0?vec4(6.,13.,-16.,2.5):i==1?vec4(-12.,7.,12.,1.5):vec4(10.,9.,14.,1.5); }
vec3 LC(int i){ return i==0?vec3(1.,.86,.62)*260.:i==1?vec3(.95,.45,.55)*150.:vec3(.4,.55,1.)*150.; }
const float H[9]=float[9](1.5,2.15,1.85,2.75,2.4,3.5,3.15,4.35,5.3);
float bw(){ return uTall==1?.92:1.42; }
float top(int i){ return H[i]*(uTall==1?1.12:1.); }
vec3 tip(int i){ return vec3((float(i)-4.)*bw(),top(i)+.75,0.); }
vec2 row(vec3 p){ int i=int(clamp(floor(p.x/bw()+4.5),0.,8.)); vec2 d=vec2(9,10); for(int k=-1;k<=1;k++){ int j=clamp(i+k,0,8); vec3 q=p-vec3((float(j)-4.)*bw(),0,0); float h=top(j),w=bw()*.36; d=U(d,vec2(bx(q-vec3(0,h*.5-.2,-.2),vec3(w,h*.5+.2,.55),.03),10.)); d=U(d,vec2(bx(q-vec3(0,h+.05,-.2),vec3(w+.05,.05,.60),.02),12.)); d=U(d,vec2(bx(q-vec3(0,h+.14,-.2),vec3(w*.5,.10,.25),.02),12.)); } return d; }
float line(vec3 p){ int i=int(clamp(floor(p.x/bw()+4.),0.,7.)); float d=9.; for(int k=-1;k<=1;k++){ int j=clamp(i+k,0,7); d=min(d,cap(p,tip(j),tip(j+1),.040)); } for(int k=0;k<=1;k++) d=min(d,length(p-tip(min(i+k,8)))-.105); vec3 a=tip(8),b=a+vec3(.62,1.0,0)*(uTall==1?.8:1.); vec3 u=normalize(b-a); d=min(d,cap(p,a,b,.040)); vec3 q=p-b; vec2 s=vec2(dot(q,vec3(-u.y,u.x,0)),dot(q,u)); d=min(d,max(max(abs(s.x)*.86+(s.y-.26)*.5,-s.y-.05),abs(q.z)-.05)); return d; }
vec2 back(vec3 p){ float c=1.75,i=floor(p.x/c); vec2 d=vec2(9,11); for(int k=-1;k<=1;k++){ float j=clamp(i+float(k),-9.,9.); float r=h21(vec2(j,3.)),h=2.6+3.4*r+1.6*exp(-j*j*.06); vec3 q=p-vec3((j+.5)*c,0,0); d=U(d,vec2(bx(q-vec3(0,h*.5,0),vec3(.62+.14*h21(vec2(j,8.)),h*.5,.7),.03),11.)); if(r>.5) d=U(d,vec2(bx(q-vec3(0,h+.35,0),vec3(.32,.4,.35),.03),11.)); if(r>.72) d=U(d,vec2(cap(q,vec3(0,h,0),vec3(0,h+1.9,0),.03),12.)); } return d; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ d=U(d,vec2(p.y+.012*sin(p.x*3.+2.*sin(p.z*1.2))*sin(p.z*6.+p.x)*.6,1.)); vec2 b=back(p-vec3(.7,-.4,-11.)); d=U(d,b.y==11.?vec2(b.x,13.):b); }
 if(on(1)) d=U(d,back(p-vec3(0,uTall==1?-.9:-1.7,-5.))); if(on(2)){ d=U(d,row(p)); d=U(d,vec2(line(p),20.)); }
 return d; }
vec3 bg(vec3 d){ vec2 q=d.xy/max(-d.z,.02); float y=max(d.y,0.); vec3 c=mix(vec3(.78,.32,.20),vec3(.26,.12,.26),smoothstep(.0,.20,y)); c=mix(c,vec3(.035,.045,.13),smoothstep(.12,.50,y)); if(d.z>-.05) return c*.6; float cl=fbm(q*vec2(2.4,9.)+vec2(5.,1.)); c=mix(c,vec3(.85,.40,.30)*.8,smoothstep(.52,.8,cl)*smoothstep(.34,.08,q.y)*.55);
 vec2 g=q*50.,i=floor(g); c+=vec3(1.)*smoothstep(.11,.02,length(fract(g)-.5))*step(.93,h21(i))*smoothstep(.22,.45,q.y);
 vec3 mo=normalize((uTall==1?vec3(-4.6,19.5,-20.):vec3(11.,15.4,-20.))-uCam); vec2 mq=q-mo.xy/-mo.z; float R0=uTall==1?.052:.043; float r=length(mq)/R0; c+=vec3(.75,.48,.25)*.55*exp(-max(r-1.,0.)*1.7); if(r<1.){ float cr=fbm(mq/R0*2.2+7.); float cs=smoothstep(.45,.62,cr); vec3 m=mix(vec3(1.,.84,.58),vec3(.60,.44,.28),cs*.85)*(1.06-.30*r*r); c=mix(c,m*1.25,smoothstep(1.,.985,r)); } return c; }
vec3 env(vec3 d){ return bg(d)*.75; }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1) return Mat(vec3(.010,.018,.035),.10,0.,1.6,Z);
 if(i==10||i==11||i==13){ float c=i==10?bw():1.75; vec2 q=abs(n.x)>.5?p.zy:p.xy; vec2 w=i==10?vec2(.155,.205):vec2(.19,.27); vec2 k=q/w,u=floor(k),f=abs(fract(k)-.5); float g=step(f.x,.30)*step(f.y,.32)*step(abs(n.y),.5); float h=h21(u+(i==10?0.:60.)+floor(p.z*.2)); float lit=step(i==10?.42:.60,h); vec3 a=i==10?vec3(.040,.105,.090):i==11?vec3(.065,.055,.110):vec3(.12,.075,.13); vec3 e=mix(vec3(1.,.46,.13),vec3(1.,.66,.30),h21(u+4.))*lit*g*(i==10?1.5:i==11?.75:.30)*(.6+.6*h21(u+9.)); return Mat(mix(a,vec3(.02,.03,.05),g),mix(.6,.15,g),0.,mix(.4,1.2,g),e*step(.12,p.y)); }
 if(i==12) return Mat(vec3(.09,.10,.13),.5,0.,.5,Z); if(i==20) return Mat(vec3(.1,.6,.35),.4,0.,.5,vec3(.02,1.,.28)*1.9);
 return Mat(vec3(.5),.8,0.,0.,Z); }` },

  bitcoin: { lens: .045, exposure: .72,
    wide: { cam: [-2.15, .95, 2.05], look: [-.35, 1.62, 0], win: [.21, 0, .40], focus: [-.45, 1.6, .15] }, tall: { cam: [-1.5, .9, 3.0], look: [-.10, 2.75, 0], win: [0, .0, .62], focus: [-.1, 2.3, .15] },
    layers: [],
    glsl: `
#define EPS .0016
#define FAR 50.
#define NL 3
vec4 LP(int i){ return i==0?vec4(-4.2,6.2,6.,.9):i==1?vec4(5.,4.4,4.6,.7):vec4(0.,3.,-4.5,.8); }
vec3 LC(int i){ return i==0?vec3(1.,.86,.66)*120.:i==1?vec3(1.,.62,.32)*60.:vec3(.35,.5,1.)*70.; }
vec3 cc(vec3 p){ p-=vec3(0,uTall==1?2.55:1.85,0); return p/1.86; } // the coin from the shelf, at R=.82
float face(vec2 p){ vec2 u=p/1.7+.5; return u.x<0.||u.x>1.||u.y<0.||u.y>1.?0.:textureLod(uTex,vec2(u.x,1.-u.y),0.).r; }
vec2 coin(vec3 w){ vec3 p=cc(w); float r=length(p.xy); if(r>1.||abs(p.z)>.3) return vec2((max(r-.88,abs(p.z)-.16))*1.86,1.); float a=atan(p.y,p.x); float R0=.82+.004*cos(a*150.); float d=ext(r-R0,p.z,.075,.016); d=max(d,(p.z-.037-.030*face(p.xy))*.6); return vec2(d*.8*1.86,1.); }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ d=U(d,vec2(p.y,2.)); d=U(d,coin(p)); float y=uTall==1?2.55:1.85; }
 return d; }
vec3 env(vec3 d){ vec3 c=mix(vec3(.030,.024,.030),vec3(.020,.032,.070),smoothstep(-.2,.6,d.y)); if(d.z>.05){ vec2 q=d.xy/d.z; c+=vec3(1.,.86,.66)*3.6*smoothstep(.03,-.03,b2(q-vec2(-.75,.62),vec2(.42,.30),.04)); c+=vec3(1.,.55,.25)*1.6*smoothstep(.03,-.03,b2(q-vec2(1.1,.15),vec2(.16,.7),.04)); c+=vec3(.30,.20,.12)*exp(-dot(q,q)*.8); } return c; }
vec3 bg(vec3 d){ if(d.z>-.05) return env(d); vec2 q=d.xy/-d.z; float r=length(q-vec2(0,.02)); vec3 c=mix(vec3(.040,.022,.012),vec3(.004,.004,.006),smoothstep(.0,.7,r)); for(int k=0;k<3;k++){ float s=.05+.045*float(k); vec2 g=q/s+float(k)*7.3,i=floor(g); float h=h21(i+float(k)*31.); vec2 f=fract(g)-.5-.4*(vec2(h21(i+2.),h21(i+5.))-.5); c+=vec3(1.,.62,.22)*step(.80,h)*(.10+.30*h21(i+7.))*smoothstep(.14,.08,length(f)); } return c; }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ vec3 q=cc(p); float h=face(q.xy); float s=vn(R(.6)*q.xy*vec2(6.,260.)),sm=fbm(q.xy*5.); return Mat(mix(vec3(.60,.27,.045),vec3(1.,.62,.17),clamp(.30+h*.9,0.,1.)),.20+.10*s+.12*sm*(1.-h),1.,1.,Z); }
 if(i==2){ return Mat(vec3(.006,.006,.008),.16,0.,1.5,Z); } if(i==3) return Mat(vec3(.95,.64,.28),.25,1.,1.,Z);
 return Mat(vec3(.5),.8,0.,0.,Z); }`,
    coin: objects.btc.paint.toString() },

  gifts: { lens: .02, exposure: .46,
    wide: { cam: [-2.7, 1.15, 6.6], look: [-.35, 1.55, 0], win: [0, 0, .335], focus: [1., 1., .8] }, tall: { cam: [-1.0, 1.35, 8.2], look: [.45, 1.75, 0], win: [0, -.10, .46], focus: [.5, 1., .8] },
    layers: [{ at: [.1, .5, 1.5] }, { at: [1.9, .5, 1.7] }, { at: [-.75, .4, .6] }, { at: [2.6, .6, .5] }],
    glsl: wood + `
#define EPS .0014
#define FAR 40.
#define NL 3
vec4 LP(int i){ return i==0?vec4(-6.5,5.2,5.5,1.0):i==1?vec4(3.6,6.2,5.6,1.4):vec4(.9,2.0,1.6,.3); }
vec3 LC(int i){ return i==0?vec3(1.,.93,.82)*430.:i==1?vec3(.80,.90,1.)*170.:vec3(1.,.70,.36)*4.; }
const vec3 TR=vec3(1.15,0,-.35);
// the tree: skirts of needles, baubles and little lights wound round it
float tree(vec3 p){ float b=cap(p,vec3(0,.9,0),vec3(0,2.7,0),1.25); if(b>.3) return b; float d=9.; for(int i=0;i<6;i++){ float f=float(i); vec3 q=p-vec3(0,.52+f*.40,0); float a=atan(q.z,q.x); float w=1.16-f*.175; d=min(d,roof(q-vec3(0,.05*sin(a*7.+f*2.),0),w+.05*sin(a*11.+f),.92-.05*f)-.10*(vn3(q*vec3(11.,5.,11.))-.4)-.05*vn3(q*30.)); } return d*.55; }
vec3 bau(int i){ float f=float(i),h=.60+2.15*fract(f*.382+.1),a=f*2.4+.4,r=(1.17-(h-.52)*.445)*1.0; return vec3(cos(a)*r,h,sin(a)*r); }
float bow(vec3 p,float s){ p/=s; float d=length(p)-.09; for(int i=0;i<7;i++){ vec3 q=p; float a=float(i)*.898+.3; q.xz=R(a)*q.xz; q.xy=R(-.5-.25*sin(a*3.))*q.xy; q.x-=.23; float e=abs(length(q.xy*vec2(1.,2.0))-.19)-.012; d=min(d,max(e*.5,abs(q.z)-.080)); } return d*s; }
// a wrapped box standing on y=0: paper k, ribbon k+20
vec2 gift(vec3 p,vec3 c,vec3 h,float a,float k,float s){ p-=c+vec3(0,h.y,0); p.xz=R(a)*p.xz; float bo=length(p-vec3(0,h.y*.3,0))-length(h)-s*.5; if(bo>.15) return vec2(bo,k); vec2 d=vec2(bx(p,h,.02)-.004*vn3(p*7.),k); float w=.075*s/.8+.02; d=U(d,vec2(min(max(bx(p,h+.012,.02),abs(p.x)-w),max(bx(p,h+.012,.02),abs(p.z)-w)),k+20.)); d=U(d,vec2(bow(p-vec3(0,h.y+.07*s,0),s),k+20.)); return d; }
vec2 map(vec3 p){ vec2 d=vec2(99,0); bool T=uTall==1;
 if(on(0)){ d=U(d,vec2(p.y,1.)); d=U(d,vec2(p.z+1.1,2.)); d=U(d,vec2(bx(p-vec3(0,.16,-1.1),vec3(12.,.16,.03),.01),3.)); d=U(d,vec2(length((p.xz-vec2(0,.9))*vec2(.62,1.))>2.3?length(vec3(max(length((p.xz-vec2(0,.9))*vec2(.62,1.))-2.3,0.),max(p.y-.02,0.),0.))+.001:p.y-.022-.012*vn(p.xz*70.),4.));
  vec3 q=p-TR; d=U(d,vec2(tree(q),5.)); d=U(d,vec2(cyl(q-vec3(0,.25,0),.09,.3,.02),14.)); d=U(d,vec2(cone(q,vec3(0,.0,0),vec3(0,.34,0),.24,.31),30.));
  if(length(q-vec3(0,1.6,0))<2.1){ for(int i=0;i<30;i++){ vec3 b=q-bau(i); int k=i%5; if(k<3) d=U(d,vec2(length(b)-.085,6.+float(k))); else d=U(d,vec2(length(b*vec3(1.3,1.,1.3))-.034,9.)); } vec3 u=q-vec3(0,3.42,0); float an=atan(u.x,u.y),sr=length(u.xy); float st=max(sr*cos(mod(an+PI/5.,2.*PI/5.)-PI/5.)-.085-.0*sr,abs(u.z)-.03); float sa=abs(mod(an+PI/5.,2.*PI/5.)-PI/5.); vec2 sp=sr*vec2(sin(sa),cos(sa)); st=max(dot(sp-vec2(0,.22),normalize(vec2(.62,.36))),abs(u.z)-.035); d=U(d,vec2(st*.8,15.)); }
  // a window with morning in it
  vec3 w=p-vec3(-2.75,2.15,-1.08); float fr=max(bx(w,vec3(.98,1.12,.07),.01),-bx(w,vec3(.88,1.02,.3),.0)); fr=min(fr,min(bx(w,vec3(.025,1.05,.04),.005),bx(w,vec3(.9,.025,.04),.005))); fr=min(fr,bx(w-vec3(0,-1.15,.10),vec3(1.10,.03,.14),.01)); d=U(d,vec2(fr,3.)); d=U(d,vec2(bx(w-vec3(0,0,-.01),vec3(.88,1.02,.02),0.),16.)); }
 if(on(1)) d=U(d,gift(p,vec3(.05,0,1.45),vec3(.46,.40,.40),.32,11.,.95));
 if(on(2)) d=U(d,gift(p,T?vec3(1.35,0,1.75):vec3(1.75,0,1.6),vec3(.40,.30,.36),-.30,12.,.85));
 if(on(3)) d=U(d,gift(p,T?vec3(-.85,0,.7):vec3(-.85,0,.55),vec3(.42,.52,.36),.12,12.5,.9));
 if(on(4)){ vec3 c=T?vec3(2.15,0,.5):vec3(2.75,0,.45); d=U(d,gift(p,c,vec3(.48,.42,.42),-.15,13.,.01)); d=U(d,gift(p,c+vec3(-.05,.845,0),vec3(.32,.22,.30),.25,11.5,.75)); }
 return d; }
vec3 env(vec3 d){ return vec3(.62,.58,.52)+vec3(.25,.27,.30)*smoothstep(.0,1.,d.z); } vec3 bg(vec3 d){ return env(d); }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01); vec2 q=abs(n.y)>.6?p.xz:abs(n.x)>.7?p.zy:p.xy; float pw=.94+.1*fbm(p.xy*3.);
 if(i==1) return Mat(planks(p.xz,vec3(.56,.39,.23),vec3(.40,.26,.145),.24),.34,0.,.8,Z);
 if(i==2){ float pn=p.y<1.05?1.:0.; float gr=pn*smoothstep(.02,.0,abs(fract(p.x/.34)-.5)*.34-.008); return Mat(mix(vec3(.74,.67,.56),vec3(.84,.81,.74),pn)*pw*(1.-.25*gr),.75,0.,.2,Z); } if(i==3) return Mat(vec3(.86,.84,.79),.4,0.,.6,Z);
 if(i==5) return Mat(mix(vec3(.025,.10,.050),vec3(.085,.21,.095),vn3(p*22.)),.7,0.,.2,Z); if(i==6) return Mat(vec3(.75,.045,.05),.12,.25,1.4,Z); if(i==7) return Mat(vec3(.95,.70,.34),.16,1.,1.,Z); if(i==8) return Mat(vec3(.86,.84,.80),.15,.0,1.4,Z); if(i==9) return Mat(vec3(1),.5,0.,0.,vec3(1.,.66,.25)*5.); if(i==15) return Mat(vec3(1.,.72,.30),.22,1.,1.,vec3(.25,.15,.04));
 if(i==16){ float hl=1.45+.22*sin(p.x*1.7)+.1*sin(p.x*4.); vec3 k=mix(vec3(.80,.90,1.),vec3(.50,.70,.98),smoothstep(1.4,3.2,p.y)); return Mat(vec3(0),.2,0.,.6,mix(vec3(.93,.96,1.),k,smoothstep(-.02,.05,p.y-hl))*1.15); } if(i==14) return Mat(vec3(.20,.12,.06),.7,0.,.2,Z);
 if(i==4){ float r=length((p.xz-vec2(0,.9))*vec2(.62,1.)); vec3 c=mix(vec3(.80,.75,.66),vec3(.55,.14,.10),smoothstep(.03,.0,abs(r-2.05)-.05)); return Mat(c*(.7+.5*vn(p.xz*70.)),.95,0.,0.,Z); }
 if(i==5){ float e=b2(p.xy-vec2(0,1.62),vec2(1.16,.81),0.); if(e<-.02) return Mat(vec3(.03),.5,0.,.5,vec3(.05,.045,.05)); return Mat(vec3(.92,.62,.28)*(.85+.2*vn(p.xy*30.)),.28,1.,1.,Z); }
 if(id>=30.){ return Mat(id>32.8?vec3(.62,.035,.045):id>32.4?vec3(.86,.72,.48):id>31.9?vec3(.90,.86,.78):id>31.4?vec3(.75,.05,.05):id>30.9?vec3(.88,.70,.36):vec3(.88,.80,.62),.30,.22,1.3,Z); }
 if(i==10){ vec2 f=fract(q*vec2(3.2))-.5; float s=smoothstep(.02,.0,min(abs(f.x),abs(f.y))-.03); return Mat(mix(vec3(.42,.030,.040),vec3(.60,.09,.075),s)*pw,.32,0.,1.,Z); }
 if(i==11){ vec2 f=fract(R(.785)*q*6.5)-.5; return Mat((length(f)<.14?vec3(.93,.78,.45):vec3(.045,.13,.24))*pw,.28,0.,1.1,Z); }
 if(id<12.3){ float s=step(.5,fract((q.x+q.y)*3.4)); return Mat(mix(vec3(.70,.060,.055),vec3(.86,.82,.75),s)*pw,.30,0.,1.,Z); }
 if(id<12.8){ vec2 f=fract(q*5.)-.5; float s=min(abs(f.x),abs(f.y)); return Mat(mix(vec3(.050,.20,.115),vec3(.11,.31,.17),smoothstep(.10,.08,s))*pw,.34,0.,.9,Z); }
 if(id<13.5){ vec2 f=fract(q*4.)-.5; float a=atan(f.y,f.x),r=length(f); float s=step(r,.17+.09*cos(a*6.)); return Mat(mix(vec3(.84,.79,.70),vec3(.62,.09,.075),s)*pw,.36,0.,.9,Z); }
 return Mat(vec3(.5),.8,0.,0.,Z); }` },
};
