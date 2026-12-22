#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uAcc; uniform vec2 uRes, uOff; uniform vec4 uRect; uniform int uFrame, uTall, uAOV; // uAOV: 1 flat colour 2 normals 3 id, window light, crevices (for drawn styles)
// the figure: how the upper body leans, turns; arm joints (world); hand frames; finger curl
uniform float uLean, uFwd, uTwist; uniform vec3 uHead; uniform vec3 uSR,uER,uWR,uSL,uEL,uWL; uniform mat3 uHR,uHL; uniform vec4 uCR,uCL;
out vec4 o;
uniform int uBare; uniform sampler2D uCards,uCode; float gFz=.5; // things on the shelves, the monitor's picture; which layer of the fur this path meets
float fz(float s){ return gFz*smoothstep(gFz-.3,gFz+.2,s); }
#define PI 3.14159265
const vec3 CAM=vec3(.3,1.6,4.5); const float ZW=-.75;
uint st; float rnd(){ st=st*747796405u+2891336453u; uint w=((st>>((st>>28u)+4u))^st)*277803737u; w=(w>>22u)^w; return float(w)/4294967295.0; }
float h21(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ if(uAOV>0) return .5; vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float vn3(vec3 p){ if(uAOV>0) return .5; vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
mat2 R(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
float bx(vec3 p,vec3 b,float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float bd(vec3 p,vec3 b){ return length(max(abs(p)-b,0.)); }
float cap(vec3 p,vec3 a,vec3 b,float r){ vec3 q=p-a,e=b-a; return length(q-e*clamp(dot(q,e)/dot(e,e),0.,1.))-r; }
float cone(vec3 p,vec3 a,vec3 b,float r1,float r2){ vec3 q=p-a,e=b-a; float h=clamp(dot(q,e)/dot(e,e),0.,1.); return length(q-e*h)-mix(r1,r2,h); }
float cyl(vec3 p,float r,float h,float k){ vec2 d=vec2(length(p.xz)-r,abs(p.y)-h)+k; return min(max(d.x,d.y),0.)+length(max(d,0.))-k; }
float ell(vec3 p,vec3 r){ float k0=length(p/r),k1=length(p/(r*r)); return k0*(k0-1.)/max(k1,1e-4); }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
vec2 U(vec2 a,vec2 b){ return a.x<b.x?a:b; }
// ids: 1 wall 2 floor 3 rug 4 desk 5 metal 6 screen 7 plastic 8 chair 9 shirt 10 skin 11 hair 12 jeans 13 shoe 14 mug 15 shade 16 bulb-lit 17 pot 18 leaf 19 book 20 shelf 21 right arm skin 22 right sleeve 23 keys 24 trim
const vec3 HIP=vec3(0,.56,.30);
vec3 toRest(vec3 p){ p-=HIP; p.xy=R(uLean)*p.xy; p.yz=R(uFwd)*p.yz; float t=uTwist*smoothstep(0.,.5,p.y); p.xz=R(t)*p.xz; return p+HIP; }
vec2 hand(vec3 p,vec3 w,mat3 F,vec4 c,float side,float id){ vec3 q=(p-w)*F; q.x=-q.x; // local: x across, y up, z toward the fingertips
  if(length(q-vec3(0,0,.09))>.2) return vec2(length(q-vec3(0,0,.09))-.15,id);
  float d=bx(q-vec3(0,0,.05),vec3(.038,.0125,.045),.0125); d=smin(d,cap(q,vec3(0,0,-.02),vec3(0,0,.03),.024),.03);
  for(int i=0;i<4;i++){ float x=(float(i)-1.5)*.0195, L=1.17-abs(float(i)-1.3)*.11; float a=c[i]; vec3 k=vec3(x,0,.092),m=k+vec3(x*.1,-sin(a)*.036,cos(a)*.036)*L,e=m+vec3(0,-sin(a*2.1)*.038,cos(a*2.1)*.038)*L; float f=min(cone(q,k,m,.0098,.0088),cone(q,m,e,.0088,.0074)); d=smin(d,f,.009); d-=.0016*exp(-pow((q.x-x*(.45+6.*clamp(q.z,0.,.092)))/.0032,2.))*smoothstep(.0,.03,q.z)*smoothstep(.10,.07,q.z)*step(0.,q.y); d-=.0022*exp(-dot(q-k-vec3(0,.009,0),q-k-vec3(0,.009,0))/.00007); }
  vec3 t0=vec3(-side*.03,-.004,.022),t1=t0+vec3(-side*.030,-.008,.032),t2=t1+vec3(-side*.008,-.006,.030); d=smin(d,min(cone(q,t0,t1,.014,.011),cone(q,t1,t2,.011,.0085)),.014); return vec2(d,id); }
vec2 arm(vec3 p,vec3 s,vec3 e,vec3 w,mat3 F,vec4 c,float side,float ids,out float sleeve){ sleeve=9.;
  float b=min(cap(p,s,e,.1),cap(p,e,w,.09)); vec2 r=hand(p,w,F,c,side,ids); if(b>.12) return U(r,vec2(b,ids));
  vec3 fa=normalize(w-e); float ft=clamp(dot(p-e,fa)/length(w-e),0.,1.),fr=.0375+.0065*sin(PI*pow(ft,.62))-.0125*smoothstep(.25,1.,ft); vec3 fq=p-e-fa*clamp(dot(p-e,fa),0.,length(w-e)); float sk=smin(cone(p,s,e,.05,.0385),(length(fq)-fr)*.95,.035); sk+=.0012*(vn3(p*40.)-.5); r.x=smin(r.x,sk,.025);
  vec3 ax=normalize(e-s),q=p-s; float t=dot(q,ax),L=length(e-s)*.62; float wr=.005*sin(t*70.+vn3(p*22.)*5.)*vn3(p*14.); float rad=length(q-ax*t);
  float sl=max(rad-mix(.066,.068,clamp(t/L,0.,1.))-wr,t-L); sl=max(sl,-(t+.03)); float inn=max(rad-.060,-(t-L+.03)); sl=max(sl,-inn); sleeve=sl; return r; }
vec2 body(vec3 p){ vec3 q=toRest(p); vec2 d=vec2(9,0); vec3 m=vec3(abs(q.x),q.yz);
  float t=ell(q-vec3(0,.60,.31),vec3(.175,.13,.145)); t=smin(t,ell(q-vec3(0,.79,.295),vec3(.160,.22,.118)),.10); t=smin(t,ell(q-vec3(0,.985,.27),vec3(.190,.185,.125)),.10);
  t=smin(t,cap(m,vec3(.03,1.115,.255),vec3(.165,1.095,.262),.060),.07); t=smin(t,cap(m,vec3(.02,1.185,.238),vec3(.10,1.125,.252),.040),.05);
  t+=.012*exp(-pow(q.x*16.,2.))*smoothstep(.32,.40,q.z)*smoothstep(1.12,.95,q.y); // spine
  if(t<.05){ float a=vn3(q*vec3(9.,17.,9.)+vec3(q.y*6.,0,0)),b=vn3(vec3(q.x*14.+q.y*24.,q.y*9.-q.x*8.,q.z*9.)); float low=smoothstep(1.05,.7,q.y); t-=.022*(a-.5)*(.45+low)+.011*pow(1.-abs(b*2.-1.),2.5)*(.35+.9*low); }
  float nk=length((q-vec3(0,1.185,.232)).xz*vec2(1.,.92)); float hole=max(nk-.068-.25*max(q.y-1.19,0.),1.165-q.y+.25*(q.z-.232)*-1.); t=max(t,-hole);
  float s1,s2; vec2 a1=arm(p,uSR,uER,uWR,uHR,uCR,1.,21.,s1),a2=arm(p,uSL,uEL,uWL,uHL,uCL,-1.,10.,s2); t=smin(t,min(s1,s2),.055);
  d=U(a1,a2); d=U(d,vec2(t*.70,9.)); vec3 k=q-vec3(0,1.183,.234); k.yz=R(-.27)*k.yz; float col=length(vec2(length(k.xz)-.0685,k.y))-.0062; d=U(d,vec2(col,9.));
  // neck and head turn on their own
  vec3 h=q-vec3(0,1.225,.225); h.xz=R(uHead.x*smoothstep(-.06,.05,h.y))*h.xz; h.yz=R(uHead.y*smoothstep(-.06,.05,h.y))*h.yz; h.xy=R(uHead.z*smoothstep(-.06,.05,h.y))*h.xy; vec3 hm=vec3(abs(h.x),h.yz);
  float sk=cone(h,vec3(0,-.09,.022),vec3(0,.05,.002),.060,.056); sk=smin(sk,ell(h-vec3(0,.112,-.012),vec3(.0765,.103,.095)),.03); sk=smin(sk,ell(h-vec3(0,.035,-.05),vec3(.058,.06,.065)),.04);
  vec3 er=hm-vec3(.083,.092,-.006); er.xz=R(-.45)*er.xz; float ear=ell(er,vec3(.0085,.032,.0195)); ear=max(ear,-ell(er-vec3(.007,.002,-.002),vec3(.006,.021,.011))); sk=smin(sk,ear,.008); d=U(d,vec2(sk*.9,10.));
  vec3 g=h-vec3(0,.120,-.010); float hd=ell(g,vec3(.0895,.110,.108))+.013*smoothstep(.10,.015,h.y); if(hd<.03){ vec3 cw=g-vec3(.012,.085,.05); float an=atan(cw.x,cw.z+.03),rr=length(cw); float fl=an*9.+rr*10.; float lock=vn(vec2(fl*2.3+vn(vec2(rr*30.,an*3.))*1.4,rr*22.)),fine=vn(vec2(fl*13.,rr*30.)); float tp=smoothstep(.0,.10,h.y); hd-=(.0075*(lock-.45)+.012*fz(vn(vec2(fl*11.,rr*24.))*.6+lock*.4))*(.22+.78*tp); float side=smoothstep(.05,.085,abs(h.x)); float line=mix(.004+.012*vn(vec2(h.x*220.,2.))+1.6*h.x*h.x,.075,side*smoothstep(.03,-.02,h.z)); hd=max(hd,(line-h.y)*.8); hd=max(hd,-(length(er.yz*vec2(.8,1.))-.030)*step(.06,hm.x)); }
  d=U(d,vec2(hd*.62,11.));
  // legs do not lean
  if(p.y<.75){ vec3 l=vec3(abs(p.x),p.yz); float j=cone(l,vec3(.085,.555,.27),vec3(.12,.545,-.17),.088,.066); j=smin(j,cone(l,vec3(.12,.545,-.17),vec3(.125,.10,-.08),.064,.052),.04); j-=.009*vn3(p*vec3(14.,26.,14.))+.004*pow(1.-abs(vn3(vec3(p.x*20.+p.y*18.,p.y*34.,p.z*16.))*2.-1.),3.); d=U(d,vec2(j*.8,12.)); float s=smin(ell(l-vec3(.125,.055,-.14),vec3(.045,.045,.125)),ell(l-vec3(.125,.075,-.07),vec3(.042,.055,.06)),.03); s=max(s,-p.y+.004); d=U(d,vec2(s,13.)); }
  return d; }
vec2 chair(vec3 p){ vec2 d; vec3 q=p-vec3(0,.795,.50); q.z+=q.x*q.x*1.1-.02+.12*(q.y-.05)*(q.y-.05); float bk=bx(q,vec3(.215,.165,.026),.024); float st=smoothstep(.004,.0,abs(abs(q.x)-.105)-.001)+smoothstep(.004,.0,abs(abs(q.y)-.135)-.001); bk+=.003*min(st,1.); d=vec2(bk*.85,8.);
  d=U(d,vec2(bx(p-vec3(0,.468,.28),vec3(.245,.042,.235),.035),8.)); d=U(d,vec2(bx(p-vec3(0,.575,.562),vec3(.026,.150,.007),.005),5.)); d=U(d,vec2(cap(p,vec3(0,.44,.30),vec3(0,.435,.556),.018),5.)); d=U(d,vec2(cyl(p-vec3(0,.27,.28),.025,.17,.004),5.));
  vec3 b=p-vec3(0,.0,.28); float a=atan(b.z,b.x)+.3,s=2.*PI/5.; a=mod(a+s*.5,s)-s*.5; float r=length(b.xz); vec3 w=vec3(cos(a)*r,b.y,sin(a)*r); d=U(d,vec2(cone(w,vec3(.02,.115,0),vec3(.27,.075,0),.024,.015),5.)); d=U(d,vec2(cyl((w-vec3(.275,.032,0)).xzy,.030,.017,.008),7.)); return d; }
vec2 desk(vec3 p){ vec2 d=vec2(bx(p-vec3(0,.722,-.40),vec3(.93,.018,.34),.007),4.); vec3 m=vec3(abs(p.x),p.yz); d=U(d,vec2(bx(m-vec3(.84,.35,-.10),vec3(.022,.355,.022),.004),5.)); d=U(d,vec2(bx(m-vec3(.84,.35,-.68),vec3(.022,.355,.022),.004),5.)); d=U(d,vec2(bx(p-vec3(0,.68,-.68),vec3(.84,.02,.012),.003),5.));
  vec3 s=p-vec3(.0,1.19,-.55); float mo=bx(s,vec3(.60,.262,.014),.008); d=U(d,vec2(mo,(s.z>.0125&&abs(s.x)<.592&&abs(s.y)<.254)?6.:7.)); d=U(d,vec2(cap(p,vec3(0,1.1,-.60),vec3(0,.76,-.60),.018),5.)); d=U(d,vec2(bx(p-vec3(0,.745,-.58),vec3(.12,.006,.09),.005),5.));
  vec3 k=p-vec3(0,.752,-.19); k.yz=R(.06)*k.yz; float kb=bx(k,vec3(.215,.009,.066),.005); d=U(d,vec2(kb,7.)); vec2 c=vec2(.0285,.0215); vec2 g=k.xz-c*(floor(k.xz/c)+.5); if(abs(k.x)<.2&&abs(k.z)<.055) d=U(d,vec2(bx(vec3(g.x,k.y-.013,g.y),vec3(.012,.006,.0092),.003),23.));
  d=U(d,vec2(ell(p-vec3(.33,.748,-.17),vec3(.030,.020,.052)),7.));
  vec3 u=p-vec3(.55,.788,-.30); float mg=max(cyl(u,.041,.048,.006),-cyl(u-vec3(0,.012,0),.036,.048,.004)); vec3 hn=u-vec3(.048,0,0); mg=min(mg,length(vec2(length(hn.xy*vec2(1.1,.85))-.024,hn.z))-.006); d=U(d,vec2(mg,14.));
  // lamp
  vec3 l=p-vec3(.79,.74,-.44); d=U(d,vec2(cyl(l-vec3(0,.008,0),.07,.008,.004),5.)); d=U(d,vec2(cap(l,vec3(0),vec3(0,.33,0),.007),5.)); float ta=.115-.32*(l.y-.30)*.5; float sh=max(abs(length(l.xz)-ta)-.002,abs(l.y-.37)-.085); d=U(d,vec2(sh*.8,15.)); d=U(d,vec2(length(l-vec3(0,.36,0))-.03,16.));
  // books and a plant on the left
  vec3 b=p-vec3(-.72,.762,-.42); d=U(d,vec2(bx(b,vec3(.12,.02,.085),.003),19.)); b.xz=R(.12)*b.xz; d=U(d,vec2(bx(b-vec3(.01,.036,0),vec3(.105,.015,.078),.003),19.5));
  vec3 t=p-vec3(-.72,.86,-.42); d=U(d,vec2(max(cyl(t,.05+t.y*.12,.045,.006),-cyl(t-vec3(0,.02,0),.046,.045,.004))*.9,17.));
  if(length(t-vec3(0,.16,0))<.3){ float lf=9.; for(int i=0;i<11;i++){ float a=float(i)*2.4,ti=.35+.55*fract(float(i)*.618); vec3 q=t-vec3(0,.02,0); q.xz=R(a)*q.xz; float L=.16+.09*fract(float(i)*.37); q.xy=R(ti)*q.xy; q.x-=q.y*q.y*1.1; float v=clamp(q.y/L,0.,1.); lf=min(lf,max(max(abs(q.x-.12*q.z*q.z/.03*.1)-.0012,abs(q.z)-.026*sin(PI*pow(v,.8))-.0015),max(-q.y,q.y-L))); } d=U(d,vec2(lf*.55,18.)); } return d; }
float shelfOne(vec3 p,vec3 c,float w){ float d=bx(p-c,vec3(w,.014,.125),.004); return d; }
vec2 shelves(vec3 p){ float d; if(uTall==1){ d=min(shelfOne(p,vec3(.52,2.10,-.625),.80),shelfOne(p,vec3(.52,1.57,-.625),.80)); } else { vec3 m=vec3(abs(p.x),p.yz); d=min(shelfOne(m,vec3(1.66,1.32,-.625),.56),shelfOne(m,vec3(1.66,.78,-.625),.42)); } return vec2(d,20.); }

// ---- the dog, curled on the rug. ids: 30 coat 31 head 32 nose 33 eye 36 legs 37 tail
uniform vec3 uDH; uniform mat3 uDF; uniform float uDB,uDE,uDL,uDT;
const vec3 D0=vec3(.84,.014,.55); const float HS=1.17;
vec3 headL(vec3 p){ return (p-D0-uDH)*uDF; }
float strands(vec3 q){ float a=vn3(q),b=vn3(q*vec3(2.1,2.3,1.7)+7.); return a*.65+b*.35; }
vec3 flow(vec3 p){ float dr=.30+.9*smoothstep(.02,.2,p.z); p.xy=R(-.35*dr)*p.xy; p.y+=.012*sin(p.x*19.+p.z*11.); return vec3(p.x*21.,p.y*165.,p.z*165.); }
vec2 dog(vec3 w){ vec3 p=w-D0; vec2 d=vec2(9,0); float br=uDB;
  float t=ell(p-vec3(.19,.120,-.015),vec3(.165,.128,.150)); t=smin(t,ell(p-vec3(.02,.130,-.075),vec3(.20,.132+.006*br,.135+.004*br)),.09); t=smin(t,ell(p-vec3(-.15,.118,-.025),vec3(.135,.122+.008*br,.125+.005*br)),.08);
  t=smin(t,ell(p-vec3(0,.05,.05),vec3(.27,.06,.15)),.05);
  vec3 h=p-vec3(.200,.112,.098); h.xy=R(.35)*h.xy; t=smin(t,ell(h,vec3(.142,.104,.092)),.022);
  vec3 nb=vec3(-.17,.150,.0); t=smin(t,cone(p,nb,uDH+uDF*vec3(0,-.012,-.035),.098,.066),.07);
  if(t<.05){ vec3 f=flow(p); float s=vn3(f*vec3(1.3,2.2,2.2)),m=vn3(f*vec3(.9,.36,.36)+5.),c=vn3(f*vec3(.5,.12,.12)+3.); t-=.012*(c-.5)+.007*(m-.5)+.019*fz(s*.65+m*.35); } d=U(d,vec2(t*.62,30.));
  // tail round the front, legs tucked under
  vec3 a=vec3(.335,.075,.06),b=vec3(.27,.056,.205),c=vec3(.08,.050,.235),e=vec3(-.09+.01*uDT,.046+.030*abs(uDT),.215+.035*uDT); float tl=smin(cone(p,a,b,.042,.052),smin(cone(p,b,c,.052,.054),cone(p,c,e,.054,.018),.03),.03);
  if(tl<.04){ vec3 q=vec3(p.x*24.+p.z*18.,(p.y-p.x*.25)*165.,(p.z+p.x*.2)*165.); float m=vn3(q*vec3(1.1,.3,.3)); tl-=.012*(m-.5)+.022*fz(vn3(q*vec3(1.3,2.,2.))*.6+m*.4); } d=U(d,vec2(tl*.6,37.));
  float lg=smin(cone(p,vec3(-.13,.055,.05),vec3(-.205,.032,.180),.040,.025),ell(p-vec3(-.222,.025,.206),vec3(.030,.022,.036)),.02); lg=min(lg,smin(cone(p,vec3(-.20,.05,.0),vec3(-.318,.030,.125),.036,.024),ell(p-vec3(-.336,.024,.150),vec3(.029,.021,.036)),.02));
  if(lg<.03){ float kx=p.x<-.28?p.x+.336:p.x+.222; float kz=p.z-(p.x<-.28?.150:.206); kx+=kz*.45; lg+=.0050*smoothstep(.0045,.0,abs(abs(kx)-.0095))*smoothstep(.0,.016,kz); lg-=.005*fz(vn3(p*vec3(300.,160.,160.))); } d=U(d,vec2(lg*.75,36.));
  // head: x across, y up, z to the nose
  vec3 q=headL(w)/HS; if(length(q-vec3(0,.03,.03))>.22) return U(d,vec2((length(q-vec3(0,.03,.03))-.17)*HS,31.)); vec3 m=vec3(abs(q.x),q.yz);
  float k=ell(q-vec3(0,.004,-.006),vec3(.066,.060,.076)); k=smin(k,ell(m-vec3(.036,-.018,.008),vec3(.038,.044,.056)),.03); k=smin(k,ell(m-vec3(.024,.026,.046),vec3(.022,.016,.022)),.018);
  float mz=cone(vec3(q.x,q.y*1.05,q.z),vec3(0,-.016,.052),vec3(0,-.023,.128),.036,.0225); mz=smin(mz,cone(q,vec3(0,-.040,.04),vec3(0,-.040,.112),.026,.0135),.012); k=smin(k,mz,.026);
  k+=.0022*smoothstep(.0028,.0,abs(q.y+.0335-.10*(q.z-.09)*step(q.z,.09)))*smoothstep(.055,.085,q.z); // mouth
  k=max(k,-(length(m-vec3(.0305,.0135,.0625))-.0122));
  vec3 ea=m-vec3(.040,.040,-.018); ea.yz=R(-.55*uDE)*ea.yz; ea.xy=R(.20+.30*uDE)*ea.xy; float hh=clamp(ea.y/.092,0.,1.); float wd=.041*(1.-pow(hh,1.5))+.0035; float er=max(length(vec2(max(abs(ea.x)-wd*.72,0.),ea.z*1.0))-wd*.30-.002,max(-ea.y-.02,ea.y-.094)); er=max(er,-(length(vec2(max(abs(ea.x)-wd*.40,0.),(ea.z-wd*.34)))-wd*.24)); k=smin(k,er*.8,.012);
  if(k<.03){ vec3 f=vec3(q.x*150.,q.y*150.,q.z*42.); float sh=smoothstep(.12,.03,q.z); k-=(.0085*fz(vn3(f*2.)*.6+vn3(f*.5)*.4)+.005*(vn3(f*.3)-.5))*(.25+.75*sh)*smoothstep(.012,.022,length(m-vec3(.0305,.0135,.066))); } d=U(d,vec2(k*.6*HS,31.));
  vec3 ey=m-vec3(.0300,.0130,.0605); d=U(d,vec2((length(ey)-.0122)*HS,33.)); vec3 ly=ey; ly.xy=R(-.22)*ly.xy; float ld=length(ey)-.0141; ld=max(ld,mix(.0080,-.0002,uDL)-abs(ly.y+mix(.0,.0042,uDL))); d=U(d,vec2(ld*.8*HS,34.));
  float ns=ell(q-vec3(0,-.0085,.1475),vec3(.0150,.0108,.0105)); ns=smin(ns,ell(q-vec3(0,-.017,.146),vec3(.006,.010,.007)),.006); ns=max(ns,-ell(m-vec3(.0078,-.0095,.1565),vec3(.0040,.0030,.0050))); d=U(d,vec2(ns*.8*HS,32.)); return d; }
const vec3 TAN=vec3(.34,.195,.095),CREAM=vec3(.52,.385,.25);
vec3 coat(vec3 w,int i){ vec3 p=w-D0; vec3 f=flow(p); float s=strands(f*1.3),n=vn3(p*22.); vec3 blk=mix(vec3(.013,.012,.0125),vec3(.070,.060,.055),s*s);
  if(i==36) return mix(TAN,CREAM,.35+.5*n)*(.75+.5*strands(p*vec3(140.,80.,80.)));
  if(i==37){ float u=smoothstep(.012,-.024,p.y-.052+.03*(n-.5)); return mix(blk,mix(TAN,CREAM,.3+.6*s),u*.95); }
  if(i==30){ vec3 h=p-vec3(.200,.112,.098); h.xy=R(.35)*h.xy; float e=length(h.xy/vec2(.142,.104))+.10*(n-.5); float rim=smoothstep(.13,.03,abs(e-.93))*smoothstep(.03,-.05,h.x-h.y*.25)*step(.0,h.z+.05); vec3 c=mix(blk,vec3(.085,.050,.030)*(.6+.8*s),smoothstep(.45,.75,vn3(p*vec3(9.,11.,9.)+4.))*.65); c=mix(c,mix(TAN,CREAM,s),rim*smoothstep(.25,.6,s+.15)*.62); float th=smoothstep(.10,.05,length((p-uDH-uDF*vec3(0,-.075,.02))*vec3(1.,1.,1.))); return mix(c,mix(TAN,CREAM,s*.8),th*.8); }
  vec3 q=headL(w)/HS; vec3 m=vec3(abs(q.x),q.yz); vec3 g=vec3(q.x*170.,q.y*170.,q.z*50.); float r=strands(g); vec3 c=mix(vec3(.013,.012,.012),vec3(.068,.059,.054),r*r); float j=.010*(r-.5);
  float tn=.62*smoothstep(.0150,.0045,length((m-vec3(.0225,.0385,.060))*vec3(1.1,1.,.6))+j); // brows
  tn=max(tn,smoothstep(.004,-.006,q.y+.030-.012*smoothstep(.10,.05,q.z)+j)*smoothstep(-.05,.01,q.z)); // jaw and lips
  tn=max(tn,.85*smoothstep(.030,.013,length((m-vec3(.054,-.016,.030))*vec3(.8,1.25,.8))+j)); // cheeks
  vec3 ea=m-vec3(.040,.040,-.018); ea.yz=R(-.55*uDE)*ea.yz; ea.xy=R(.20+.30*uDE)*ea.xy; float hh=clamp(ea.y/.092,0.,1.),wd=.041*(1.-pow(hh,1.5))+.0035; float inn=smoothstep(.10,.2,hh)*smoothstep(wd*.62,wd*.40,abs(ea.x))*smoothstep(-.002,.004,ea.z);
  c=mix(c,mix(TAN,CREAM,.2+.6*r)*(.8+.4*r),tn); return mix(c,vec3(.115,.075,.058)*(.6+.9*r),inn); }
vec2 map(vec3 p){ vec2 d=vec2(p.z-ZW,1.); d=U(d,vec2(bx(p-vec3(0,.055,ZW),vec3(9.,.055,.014),.004),24.)); d=U(d,vec2(p.y,2.));
  vec3 r=p-vec3(.35,0,.62); float rd=bx(r,vec3(1.45,.016,.72),.012); if(rd<.02) rd-=.009*fz(vn(p.xz*260.))+.004*vn(p.xz*60.); d=U(d,vec2(rd*.7,3.));
  float b; b=bd(p-vec3(0,1.02,-.40),vec3(.95,.45,.38)); if(b<.05) d=U(d,desk(p)); else d=U(d,vec2(b,4.)); b=bd(p-vec3(0,.34,-.4),vec3(.95,.36,.34)); if(b<.05) d=U(d,desk(p)); else d=U(d,vec2(b,4.));
  b=bd(p-vec3(0,.49,.32),vec3(.32,.5,.32)); if(b<.05) d=U(d,chair(p)); else d=U(d,vec2(b,8.));
  b=min(bd(p-vec3(.12,.80,.12),vec3(.50,.72,.42)),bd(p-vec3(.45,.55,.5),vec3(.35,.6,.4))); if(b<.06) d=U(d,body(p)); else d=U(d,vec2(b,9.));
  d=U(d,shelves(p));
  b=bd(p-vec3(.80,.20,.57),vec3(.46,.24,.32)); if(b<.05) d=U(d,dog(p)); else d=U(d,vec2(b,30.)); return d; }
vec2 wallAt(vec3 p){ return CAM.xy+(p.xy-CAM.xy)*((ZW-CAM.z)/(p.z-CAM.z)); }
vec4 card(vec3 p){ vec2 w=wallAt(p); return textureLod(uCards,(w-vec2(-2.45,-.80))/vec2(4.9,3.9),0.); }
struct Mat{ vec3 c; float rough,metal,coat; vec3 e; };
vec3 plank(vec2 p){ float w=.13; float i=floor(p.y/w); p.x+=h21(vec2(i,1.))*3.; float j=floor(p.x/1.3); float t=h21(vec2(i,j)); float g=vn(vec2(p.x*2.+t*30.,p.y*60.))*.5+vn(vec2(p.x*9.,p.y*260.+t*9.))*.5; float r=fract(3.*fbm(vec2(p.x*.7+t*20.,p.y*9.))); vec3 c=mix(vec3(.30,.175,.09),vec3(.17,.09,.042),g*.6+r*.25)*(.75+.5*t); vec2 f=abs(vec2(fract(p.x/1.3)*1.3,fract(p.y/w)*w)); return c*smoothstep(0.,.004,min(f.x,min(f.y,w-f.y))); }
vec3 walnut(vec3 p){ p*=vec3(1.,1.,1.); float r=length(vec2(p.z*3.+.3*fbm(p.xz*vec2(.9,2.)),.5+.3*fbm(vec2(p.x*.8,2.))))*14.; float f=fract(r); f=smoothstep(0.,.8,f)*smoothstep(1.,.9,f); float g=vn(vec2(p.x*7.,p.z*260.+p.y*300.))*.6+vn(vec2(p.x*22.,p.z*600.))*.4; return mix(vec3(.21,.10,.047),vec3(.09,.04,.018),f*.55+g*.45); }
vec3 headR(vec3 p){ vec3 q=toRest(p),h=q-vec3(0,1.225,.225); float k=smoothstep(-.06,.05,h.y); h.xz=R(uHead.x*k)*h.xz; h.yz=R(uHead.y*k)*h.yz; h.xy=R(uHead.z*k)*h.xy; return h; }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01); vec3 z=vec3(0);
  if(i==30||i==31||i==36||i==37) return Mat(coat(p,i)*(.35+1.15*gFz),.6,0.,i==36?.12:.45,z); if(i==32) return Mat(vec3(.016,.014,.015)*(.7+.6*vn3(p*900.)),.28,0.,1.2,z); if(i==34){ vec3 q=headL(p)/HS; vec3 e=vec3(abs(q.x),q.yz)-vec3(.0300,.0130,.0605); e.xy=R(-.22)*e.xy; float sl=smoothstep(.0016,.0004,abs(e.y+.0040+e.x*e.x*18.))*uDL; return Mat(mix(vec3(.040,.032,.028)*(.6+.8*vn3(q*vec3(700.,700.,300.))),vec3(.004),sl),.75,0.,.12,z); }
  if(i==33){ vec3 q=headL(p)/HS; vec3 e=vec3(abs(q.x),q.yz)-vec3(.0300,.0130,.0605); float r=length(e.xy-vec2(.0008,.0)); return Mat(mix(vec3(.004),mix(vec3(.34,.165,.05),vec3(.05,.02,.008),smoothstep(.0052,.0088,r)),smoothstep(.0026,.0034,r)),.05,0.,1.3,z); }
  if(i==1){ float s=fbm(p.xy*3.); return Mat(vec3(.080,.112,.114)*(.94+.12*s),.8,0.,.15,z); } if(i==24) return Mat(vec3(.62,.60,.55),.5,0.,.4,z);
  if(i==2) return Mat(plank(p.xz),.38,0.,.7,z);
  if(i==3){ vec2 q=p.xz-vec2(.35,.62); float e=max(abs(q.x)-1.33,abs(q.y)-.60); float ln=smoothstep(.012,.004,abs(e+.03)); float di=smoothstep(.02,.008,min(abs(fract((q.x+q.y)*2.6)-.5),abs(fract((q.x-q.y)*2.6)-.5))*.38)*step(e,-.07); float f=vn(p.xz*220.)*.3+.75; return Mat(mix(vec3(.56,.50,.41),vec3(.20,.15,.13),max(ln,di*.75))*f,.95,0.,0.,z); }
  if(i==4) return Mat(walnut(p),.34,0.,.8,z); if(i==20) return Mat(walnut(p+vec3(3.,0,1.))*1.1,.4,0.,.6,z);
  if(i==5) return Mat(vec3(.05,.05,.055),.4,0.,.9,z); if(i==7) return Mat(vec3(.028,.028,.03),.4,0.,.8,z); if(i==23) return Mat(vec3(.10,.10,.11),.55,0.,.4,z);
  if(i==6) { vec2 q=(p.xy-vec2(0,1.19))/vec2(1.184,.508)+.5; return Mat(vec3(.02),.25,0.,.5,pow(textureLod(uCode,q,0.).rgb,vec3(2.2))*2.6); }
  if(i==8){ float g=fbm(p.xy*60.); float w=fbm(p.xy*7.); return Mat(vec3(.25,.105,.045)*(.6+.5*w+.25*g),.36+.15*w,0.,.9,z); }
  if(i==9||i==22){ float k=.85+.3*vn(p.xy*700.); return Mat(vec3(.019,.025,.044)*k,.95,0.,.12,z); }
  if(i==10||i==21){ float s=vn3(p*90.),b=vn3(p*18.); vec3 c=vec3(.56,.325,.225)*(.93+.08*s)+vec3(.03,-.012,-.012)*b; if(p.y>.95){ vec3 h=headR(p); float f=smoothstep(-.050,.018,h.y+.012*(vn3(p*160.)-.5))*smoothstep(.03,-.02,abs(h.x)-.078)*smoothstep(-.045,.0,h.z+.02); c=mix(c,vec3(.10,.056,.032),f*(.55+.35*vn3(p*vec3(500.,150.,500.)))); } if(p.y<.95){ float hr=vn3(p*vec3(520.,150.,520.)); c*=1.-.22*smoothstep(.62,.85,hr); vec3 q=(p-uWR)*uHR; c=mix(c,c*vec3(1.08,.80,.76),.7*exp(-pow((q.z-.092)/.014,2.))*step(length(q),.2)); } return Mat(c,.5,0.,.5,z); }
  if(i==11){ float s=vn3(p*vec3(260.,60.,260.)); return Mat(mix(vec3(.040,.021,.011),vec3(.13,.072,.038),s*s)*(.4+1.1*gFz),.5,0.,.8,z); }
  if(i==12){ float s=vn(vec2(p.x+p.z,p.y)*900.); return Mat(vec3(.05,.075,.12)*(.7+.6*s),.9,0.,.1,z); } if(i==13) { vec3 c=p.y<.026?vec3(.60,.58,.53):vec3(.42,.41,.39)*(.85+.3*vn3(p*500.)); c*=1.-.65*smoothstep(.0025,.0,abs(p.y-.027)); float hx=abs(abs(p.x)-.125); if(p.z>-.075&&p.y>.045&&hx<.020) c=vec3(.03,.045,.08); return Mat(c,.6,0.,.25,z); }
  if(i==14) return Mat(vec3(.72,.68,.60),.15,0.,1.,z); if(i==15) return Mat(vec3(.75,.66,.5),.9,0.,0.,vec3(5.2,2.9,1.25)*(.55+.75*exp(-pow((p.y-1.09)*11.,2.)))); if(i==16) return Mat(vec3(1),.5,0.,0.,vec3(150.,88.,40.));
  if(i==17) return Mat(vec3(.46,.22,.13)*(.85+.3*vn3(p*60.)),.8,0.,.2,z); if(i==18) return Mat(mix(vec3(.03,.10,.035),vec3(.07,.19,.06),vn3(p*30.)),.35,0.,.8,z); if(i==19) return Mat(id>19.2?vec3(.45,.13,.07):vec3(.06,.13,.21),.6,0.,.4,z);
  if(i==40||i==41){ vec3 c=pow(card(p).rgb,vec3(2.2)); return Mat(c*(i==41?.9:.72),i==41?.3:.6,0.,i==41?1.6:.3,z); }
  return Mat(vec3(.02),.9,0.,0.,z); }
// a tall window off to the left, a bright room behind the camera
vec3 env(vec3 d){ vec3 c=mix(vec3(.010,.010,.013),vec3(.030,.030,.038),smoothstep(-.2,.9,d.y)); c+=vec3(.05,.038,.03)*smoothstep(.2,1.,d.z); c+=vec3(1.,.62,.34)*4.2*smoothstep(.93,.965,dot(d,normalize(vec3(.78,.42,.55))));
  if(d.x<-.03){ vec2 q=vec2(d.z,d.y)/-d.x; vec2 w=q-vec2(.42,.42); vec2 u=abs(w)-vec2(.55,.62); float e=max(u.x,u.y); float bars=smoothstep(.015,.04,abs(w.x))*smoothstep(.015,.04,abs(w.y-.05)); c+=vec3(.40,.56,1.)*4.6*smoothstep(.03,-.03,e)*bars; } return c; }
vec3 nrm(vec3 p,float w){ vec2 e=vec2(w,-w); return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x); }
float march(vec3 ro,vec3 rd,float t,out float id){ id=-1.; for(int i=0;i<170;i++){ vec3 p=ro+rd*t; vec2 h=map(p); if(h.x<.0005+.00012*t){ id=h.y; return t; } t+=h.x*.95; if(t>9.||p.y>4.5||p.z>5.2||abs(p.x)>7.) break; } return -1.; }
float trace(vec3 ro,vec3 rd,float t,out float id){ float h=march(ro,rd,t,id); for(int k=0;k<2;k++){ float z=k==0?-.62:-.735; float q=(z-ro.z)/rd.z; if(q>.004&&(h<0.||q<h)){ vec3 p=ro+rd*q; vec2 w=wallAt(p); bool nm=uTall==1?w.y>2.42:abs(w.x)<.6&&w.y>1.5; if(nm==(k==1)&&card(p).a>.88){ id=k==0?40.:41.; h=q; } } } return h; }
vec3 cosd(vec3 n){ float a=2.*PI*rnd(),z=2.*rnd()-1.,r=sqrt(1.-z*z); return normalize(n+vec3(r*cos(a),r*sin(a),z)*.999); }
vec3 ball(){ float a=2.*PI*rnd(),z=2.*rnd()-1.,r=sqrt(1.-z*z); return vec3(r*cos(a),r*sin(a),z)*pow(rnd(),.333); }
void main(){ vec2 fc=gl_FragCoord.xy+uOff; st=uint(fc.x)*1973u+uint(fc.y)*9277u+uint(uFrame)*26699u+1u; rnd();rnd(); vec4 prev=texelFetch(uAcc,ivec2(gl_FragCoord.xy),0);
  vec2 uv=(fc+(uAOV>1?vec2(0):vec2(rnd(),rnd())-.5))/uRes; vec3 tg=vec3(mix(uRect.x,uRect.z,uv.x),mix(uRect.y,uRect.w,uv.y),ZW); vec3 ro=CAM,rd=normalize(tg-CAM); gFz=rnd(); if(uAOV==0){ vec3 fp=CAM+rd*((.42-CAM.z)/rd.z); float a=2.*PI*rnd(),l=.019*sqrt(rnd()); ro+=vec3(cos(a)*l,sin(a)*l,0.); rd=normalize(fp-ro); } bool direct=true; float id; float t=trace(ro,rd,2.6,id); float tag=0.;
  if(id>20.5&&id<22.5) tag=1.; else if(id>5.5&&id<6.5) tag=1./4096.;
  if(uAOV>0){ vec3 p=ro+rd*t,n=nrm(p,.0011); if(uAOV==1){ Mat m=mat(p,n,id); int i=int(id+.01); o=prev+vec4(i==15?vec3(1.,.80,.48):i==16?vec3(1.):m.c,0.); return; }
    if(uAOV==2){ o=vec4(n*.5+.5,1.); return; } float q; vec3 w=normalize(vec3(-1.,.42+(rnd()-.5)*.7,.42+(rnd()-.5)*.7)); float l=march(p+n*.004,w,0.,q)<0.?max(dot(n,w),0.):0.; vec3 c=cosd(n); float a=march(p+n*.004,c,0.,q); o=prev+vec4(id/64.,l,a<0.||a>.45?1.:a/.45,t/8.); return; }
  vec3 thr=vec3(1),L=vec3(0);
  for(int b=0;b<4;b++){ if(t<0.){ L+=thr*min(env(rd),vec3(b==0?3.:11.)); break; } vec3 p=ro+rd*t; int I=int(id+.01); bool fur=I==30||I==31||I==36||I==37||I==11; vec3 n=I>=40?vec3(0,0,sign(-rd.z)):nrm(p,fur?.0045:.0011); if(fur) n=normalize(n+.55*ball()); if(dot(n,rd)>0.) n=normalize(n-2.*dot(n,rd)*rd); Mat m=mat(p,n,id); if(uBare==1&&b==0&&tag>0.&&tag<.5); else if(I!=16||direct) L+=thr*min(m.e*(I==6&&b>0?2.6:I==15&&b==0?.42:1.),vec3(b==0?9.:40.));
    float f=pow(1.-clamp(dot(n,-rd),0.,1.),5.); vec3 dr; float F=m.coat*(.04+.96*f*(1.-m.rough*.75)); float pr=m.coat>0.?clamp(F*2.,.05,.9):0.;
    if(rnd()<pr){ thr*=F/pr; dr=normalize(reflect(rd,n)+ball()*m.rough); if(dot(dr,n)<0.) dr=reflect(dr,n); direct=b<1&&m.rough<.45; } else { thr*=m.c*(1.-F)/(1.-pr); dr=cosd(n); direct=false;
      if(I!=16&&I!=15){ vec3 q=vec3(.79,1.10,-.44)+normalize(ball())*.030-p; float D=length(q),qi; q/=D; float c=dot(n,q); if(c>0.){ float h=trace(p+n*.004,q,0.,qi); if(qi>15.9&&qi<16.1) L+=thr*min(vec3(150.,88.,40.)*c*.0009/(D*D)*5.,vec3(4.)); } } }
    ro=p+n*.0025; rd=dr; if(b>1){ float q=clamp(max(thr.r,max(thr.g,thr.b)),.05,1.); if(rnd()>q) break; thr/=q; } t=trace(ro,rd,0.,id); }
  o=prev+vec4(min(L,vec3(9)),tag); }
