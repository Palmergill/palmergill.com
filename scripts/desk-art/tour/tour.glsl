#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uAcc,uTex; uniform vec2 uRes,uOff; uniform vec3 uCam; uniform mat3 uAim; uniform vec4 uWin; uniform float uLens,uFocus; uniform int uFrame,uTall,uLayer,uBare;
out vec4 o;
#define PI 3.14159265
uint st; float rnd(){ st=st*747796405u+2891336453u; uint w=((st>>((st>>28u)+4u))^st)*277803737u; w=(w>>22u)^w; return float(w)/4294967295.0; }
float h21(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float vn3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
mat2 R(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
float bx(vec3 p,vec3 b,float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float b2(vec2 p,vec2 b,float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float ext(float d,float z,float h,float r){ vec2 w=vec2(d+r,abs(z)-h+r); return min(max(w.x,w.y),0.)+length(max(w,0.))-r; }
float cap(vec3 p,vec3 a,vec3 b,float r){ vec3 q=p-a,e=b-a; return length(q-e*clamp(dot(q,e)/dot(e,e),0.,1.))-r; }
float cone(vec3 p,vec3 a,vec3 b,float r1,float r2){ vec3 q=p-a,e=b-a; float h=clamp(dot(q,e)/dot(e,e),0.,1.); return (length(q-e*h)-mix(r1,r2,h))*.8; }
float cyl(vec3 p,float r,float h,float k){ vec2 d=vec2(length(p.xz)-r,abs(p.y)-h)+k; return min(max(d.x,d.y),0.)+length(max(d,0.))-k; }
float roof(vec3 p,float r,float h){ vec2 q=vec2(length(p.xz),p.y); vec2 n=normalize(vec2(h,r)); return max(dot(q-vec2(r,0.),n),-q.y); } // a cone standing on y=0
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
vec2 U(vec2 a,vec2 b){ return a.x<b.x?a:b; }
struct Mat{ vec3 c; float rough,metal,coat; vec3 e; };
const vec3 Z=vec3(0);
vec4 tx(vec2 uv){ return textureLod(uTex,vec2(uv.x,1.-uv.y),0.); }
int gL=-1; // -1: everything; 0: only what stays put; k: only the k-th thing that moves
bool on(int k){ return gL<0?uBare==0||k==0:gL==k; }
//SCENE//
vec3 nrm(vec3 p,float t){ float w=EPS*(1.+.15*t); vec2 e=vec2(w,-w); return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x); }
float march(vec3 ro,vec3 rd,out float id){ float t=0.; id=-1.; for(int i=0;i<200;i++){ vec3 p=ro+rd*t; vec2 h=map(p); if(h.x<EPS*.4+.00012*t){ id=h.y; return t; } t+=h.x*.92; if(t>FAR) break; } return -1.; }
vec3 ball(){ float a=2.*PI*rnd(),z=2.*rnd()-1.,r=sqrt(1.-z*z); return vec3(r*cos(a),r*sin(a),z)*pow(rnd(),.333); }
vec3 sph(){ float a=2.*PI*rnd(),z=2.*rnd()-1.,r=sqrt(1.-z*z); return vec3(r*cos(a),r*sin(a),z); }
void main(){ vec2 fc=gl_FragCoord.xy+uOff; st=uint(fc.x)*1973u+uint(fc.y)*9277u+uint(uFrame)*26699u+1u; rnd();rnd(); vec4 prev=texelFetch(uAcc,ivec2(gl_FragCoord.xy),0);
  vec2 uv=(fc+vec2(rnd(),rnd())-.5)/uRes; vec3 ro=uCam,rd=vec3(mix(uWin.xy,uWin.zw,uv),1.);
  { vec3 fp; float a=2.*PI*rnd(),l=uLens*sqrt(rnd()); fp=uAim*(rd*uFocus); ro+=uAim*vec3(cos(a)*l,sin(a)*l,0.); rd=normalize(uCam+fp-ro); }
  float id,t; gL=uLayer; t=march(ro,rd,id);
  if(uLayer>0){ float k; gL=0; float h=march(ro,rd,k); if(t<0.||(h>0.&&h<t)){ o=prev; return; } } else if(t<0.){ o=prev+vec4(min(bg(rd),vec3(6)),1.); return; }
  gL=-1; vec3 thr=vec3(1),L=vec3(0); float mirror=1.;
  for(int b=0;b<5;b++){
    if(t<0.){ L+=thr*min(b==0||mirror>.5?bg(rd):env(rd),vec3(6.)); break; }
    vec3 p=ro+rd*t,n=nrm(p,t); if(dot(n,rd)>0.) n=normalize(n-2.*dot(n,rd)*rd); Mat m=mat(p,n,id); L+=thr*min(m.e,vec3(b==0?8.:5.));
    float f=pow(1.-clamp(dot(n,-rd),0.,1.),5.); vec3 dr; bool dif=false;
    if(rnd()<m.metal){ dr=normalize(reflect(rd,n)+ball()*m.rough); thr*=m.c+(1.-m.c)*f; if(dot(dr,n)<0.) dr=reflect(dr,n); mirror=m.rough<.3?1.:0.; }
    else { float F=m.coat*(.04+.96*f*(1.-m.rough*.75)); float pr=m.coat>0.?clamp(F*2.,.05,.9):0.;
      if(rnd()<pr){ thr*=F/pr; dr=normalize(reflect(rd,n)+ball()*m.rough); if(dot(dr,n)<0.) dr=reflect(dr,n); mirror=m.rough<.3?1.:0.; }
      else { thr*=m.c*(1.-F)/(1.-pr); dr=normalize(n+sph()*.999); dif=true; mirror=0.; } }
    if(dif||m.rough>.12){ int k=int(rnd()*float(NL)*.9999); vec4 l=LP(k); vec3 q=l.xyz+ball()*l.w-p; float D=length(q); q/=D; float c=dot(n,q);
      if(c>0.){ float g=dif?c/PI:pow(max(dot(normalize(q-rd),n),0.),2./(m.rough*m.rough+.004))*.35/(m.rough*m.rough+.05)*c; if(g>1e-4){ float qi,h=march(p+n*EPS*3.,q,qi); if(h<0.||h>D-l.w) L+=min(thr*LC(k)*float(NL)*g/(D*D),vec3(5.)); } } }
    ro=p+n*EPS*2.5; rd=dr; if(b>1){ float q=clamp(max(thr.r,max(thr.g,thr.b)),.05,1.); if(rnd()>q) break; thr/=q; }
    t=march(ro,rd,id); }
  o=prev+vec4(min(L,vec3(8)),1.); }
