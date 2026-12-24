// 合唱の合成: 歌手1人ずつ、倍音ごとに口の形（フォルマント）の強さを掛けて足す
#include <math.h>
#include <stdlib.h>
#define SR 44100
#define TB 8192
static float st[TB+1]; static int init=0;
static unsigned rs; static float rf(){rs^=rs<<13;rs^=rs>>17;rs^=rs<<5;return rs/4294967296.0f;}
// F[声部][母音 a,o,u][5]
static const float F[4][3][5]={{{800,1150,2900,3900,4950},{450,800,2830,3800,4950},{325,700,2700,3800,4950}},{{800,1150,2800,3500,4950},{450,800,2830,3500,4950},{325,700,2530,3500,4950}},{{650,1080,2650,2900,3250},{400,800,2600,2800,3000},{350,600,2700,2900,3300}},{{600,1040,2250,2450,2750},{400,750,2400,2600,2900},{350,600,2400,2675,2950}}};
static const float D[4][3][5]={{{0,-6,-28,-22,-46},{0,-11,-24,-24,-48},{0,-16,-34,-38,-56}},{{0,-4,-20,-32,-50},{0,-9,-18,-28,-50},{0,-12,-30,-38,-56}},{{0,-6,-9,-10,-22},{0,-10,-13,-13,-26},{0,-18,-20,-18,-28}},{{0,-7,-10,-10,-20},{0,-11,-19,-19,-34},{0,-18,-28,-26,-34}}};
// 制御点は 64 サンプルごと: f0[], amp[], vow[]（0=a 1=o 2=u）
void sing(int part,int seed,int nc,const float*f0,const float*amp,const float*vow,float detune,float late,float panL,float panR,float*L,float*R){
  if(!init){for(int i=0;i<=TB;i++)st[i]=sinf(2*M_PI*i/TB);init=1;}
  rs=seed*7919+12345; for(int i=0;i<20;i++)rf();
  float vr=4.8f+1.1f*rf(),vd=0.0055f+0.0045f*rf(),vp=rf(),vow_off=0.25f*(rf()-0.5f),fs=1+0.10f*(rf()-0.5f);
  double ph=rf(); int ld=(int)(late*SR/64); float a[64]={0},an[64],drift=0,since=0,shim=1; static float ph0[64]; for(int h=0;h<64;h++)ph0[h]=rf();
  float n1=0,n2=0,fcur=0;
  for(int c=0;c<nc;c++){
    int s=c-ld; if(s<0)s=0; float A=amp[s],f=f0[s];
    drift+=0.02f*(rf()-0.5f)-0.004f*drift; shim+=0.05f*(rf()-0.5f)-0.05f*(shim-1);
    if(A<1e-4f&&a[1]<1e-6f){since=0;continue;}
    since+=64.0f/SR; vp+=vr*64/SR; float vv=vd*fminf(1,fmaxf(0,(since-0.15f)/0.5f));
    float ff=f*detune*(1+0.010f*drift)*(1+vv*sinf(2*M_PI*vp)); if(fcur<20)fcur=ff;
    float v=vow[s]+vow_off; if(v<0)v=0; if(v>2)v=2; int vi=v>=1?1:0; float vt=v-vi;
    float ff5[5],g5[5]; for(int k=0;k<5;k++){ff5[k]=(F[part][vi][k]*(1-vt)+F[part][vi+1][k]*vt)*fs; g5[k]=powf(10,(D[part][vi][k]*(1-vt)+D[part][vi+1][k]*vt)/20);}
    if(ff5[0]<ff*1.03f)ff5[0]=ff*1.03f; if(ff5[1]<ff5[0]*1.25f)ff5[1]=ff5[0]*1.25f;
    int H=(int)(7000/ff); if(H>60)H=60;
    for(int h=1;h<61;h++){ if(h>H){an[h]=0;continue;} float x=h*ff,g=0; for(int k=0;k<5;k++){float bw=(k==0?95:k==1?120:210)*0.75f,d=(x-ff5[k])/bw; g+=g5[k]/sqrtf(1+d*d*(1+0.15f*d*d));}
      an[h]=A*shim*(g+0.02f/h)*powf(h,-0.25f);}
    float nl=0.010f*A;
    for(int i=0;i<64;i++){ float u=(i+1)/64.0f,fi=fcur+(ff-fcur)*u; ph+=fi/SR; if(ph>=1e6)ph-=1e6; float y=0; double p1=ph-floor(ph);
      for(int h=1;h<=60;h++){float am=a[h]+(an[h]-a[h])*u; if(am<1e-6f)continue; float p=(float)(p1*h)+ph0[h]; p-=(int)p; y+=am*st[(int)(p*TB)];}
      float w=rf()*2-1; n1+=0.42f*(w-n1); n2+=0.12f*(n1-n2); y+=nl*(n1-n2)*6*(0.6f+0.4f*st[(int)(p1*TB)]);
      long o=(long)c*64+i; L[o]+=y*panL; R[o]+=y*panR; }
    fcur=ff; for(int h=1;h<61;h++)a[h]=an[h];
  }
}
