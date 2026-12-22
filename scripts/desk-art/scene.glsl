#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uAcc, uTex, uH; uniform vec2 uRes, uHalf; uniform int uFrame;
out vec4 o;
#define PI 3.14159265
uint st; float rnd(){ st=st*747796405u+2891336453u; uint w=((st>>((st>>28u)+4u))^st)*277803737u; w=(w>>22u)^w; return float(w)/4294967295.0; }
float h21(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float vn3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
mat2 R(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
float box2(vec2 p,vec2 b,float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float box3(vec3 p,vec3 b,float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float ext(float d,float z,float h,float r){ vec2 w=vec2(d+r,abs(z)-h+r); return min(max(w.x,w.y),0.)+length(max(w,0.))-r; }
float cap(vec3 p,vec3 a,vec3 b,float r){ vec3 q=p-a,e=b-a; return length(q-e*clamp(dot(q,e)/dot(e,e),0.,1.))-r; }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
vec2 U(vec2 a,vec2 b){ return a.x<b.x?a:b; }
struct Mat{ vec3 c; float rough, metal, coat; };
// a room by a big window, top left; warm walls; a pale ceiling
vec3 env(vec3 d){
  vec3 c=mix(vec3(.06,.042,.03),vec3(.24,.205,.17),smoothstep(-.1,1.,d.z));
  if(d.z>.02){ vec2 q=d.xy/d.z;
    c+=vec3(.62,.56,.48)*exp(-dot(q-vec2(-.3,.36),q-vec2(-.3,.36))*3.4);
    vec2 w=q-vec2(-1.15,1.05); w=R(.35)*w; float e=box2(w,vec2(.75,.62),.03);
    float bars=smoothstep(.02,.05,abs(w.x))*smoothstep(.02,.05,abs(w.y));
    c+=vec3(1.,.96,.9)*21.*smoothstep(.04,-.04,e)*bars;
    c+=vec3(1.,.72,.42)*3.2*smoothstep(.5,.0,length(q-vec2(1.7,-.7))-.3);
  }
  return c;
}
vec4 tx(vec2 uv){ return texture(uTex,vec2(uv.x,1.-uv.y)); }
float hx(vec2 uv){ return texture(uH,vec2(uv.x,1.-uv.y)).r; }
//OBJECT//
vec3 nrm(vec3 p){ vec2 e=vec2(EPS,0); return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x)); }
float march(vec3 ro,vec3 rd,out float id){ float t=0.; id=-1.; for(int i=0;i<150;i++){ vec3 p=ro+rd*t; vec2 h=map(p); if(h.x<.0006){ id=h.y; return t; } t+=h.x; if(p.z<-.001||(rd.z>0.&&p.z>TOP)||t>9.) break; } return -1.; }
vec3 cosd(vec3 n){ float a=2.*PI*rnd(),z=2.*rnd()-1.,r=sqrt(1.-z*z); return normalize(n+vec3(r*cos(a),r*sin(a),z)*.999); }
vec3 ball(){ float a=2.*PI*rnd(),z=2.*rnd()-1.,r=sqrt(1.-z*z); return vec3(r*cos(a),r*sin(a),z)*pow(rnd(),.333); }
void main(){
  ivec2 px=ivec2(gl_FragCoord.xy); st=uint(px.x)*1973u+uint(px.y)*9277u+uint(uFrame)*26699u+1u; rnd();rnd();
  vec4 prev=texelFetch(uAcc,px,0);
  vec2 uv=((gl_FragCoord.xy+vec2(rnd(),rnd())-.5)/uRes*2.-1.)*uHalf;
  vec3 ro=vec3(uv,TOP),rd=vec3(0,0,-1); float id; float t=march(ro,rd,id);
  if(t<0.){ // desk: how much light this spot loses to the object
    vec3 d=cosd(vec3(0,0,1)); float w=SHADE(d); float k; float s=march(vec3(uv,.002),d,k);
    // lost light goes in the fraction of alpha, below the whole-number hit count
    o=prev; if(s>0.) o.a+=min(w,4.)/4096.; return; }
  vec3 thr=vec3(1),L=vec3(0);
  for(int b=0;b<5;b++){
    vec3 p,n; Mat m;
    if(t<0.){ if(rd.z<-.001){ p=ro+rd*(-ro.z/rd.z); n=vec3(0,0,1); m=Mat(vec3(.20,.105,.055),.5,0.,0.); } else { L+=thr*min(env(rd),vec3(b==0?20.:9.)); break; } }
    else { p=ro+rd*t; n=nrm(p); if(dot(n,rd)>0.) n=normalize(n-2.*dot(n,rd)*rd); m=mat(p,n,id); }
    float f=pow(1.-clamp(dot(n,-rd),0.,1.),5.); vec3 dr;
    if(rnd()<m.metal){ dr=normalize(reflect(rd,n)+ball()*m.rough); thr*=m.c+(1.-m.c)*f; if(dot(dr,n)<0.) dr=reflect(dr,n); }
    else { float F=m.coat*(.04+.96*f*(1.-m.rough*.7)); float pr=clamp(F*2.,.0,.9)+.05*step(.001,m.coat);
      if(rnd()<pr){ thr*=F/pr; dr=normalize(reflect(rd,n)+ball()*m.rough); if(dot(dr,n)<0.) dr=reflect(dr,n); }
      else { thr*=m.c*(1.-F)/(1.-pr); dr=cosd(n); } }
    ro=p+n*.003; rd=dr; if(b>2){ float q=max(thr.r,max(thr.g,thr.b)); if(rnd()>q) break; thr/=max(q,.05); }
    t=march(ro,rd,id);
  }
  o=prev+vec4(min(L,vec3(12)),1.);
}
