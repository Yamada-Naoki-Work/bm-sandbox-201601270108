import numpy as np, subprocess, glob, os, re, ctypes, sys
from scipy.signal import fftconvolve, butter, sosfilt
from score import *
SR=44100; V=os.environ.get('VSCO','vsco')+'/'   # VSCO 2 CE を取り出したフォルダ; rng=np.random.default_rng(7)
TAIL=5.0; N=int((BARS*4*BEAT+TAIL)*SR); LOOP=BARS*4*BEAT
_c={}
def load(p):
    if p not in _c:
        r=subprocess.run(['ffmpeg','-v','error','-i',p,'-f','f32le','-ac','2','-ar',str(SR),'-'],capture_output=True).stdout
        x=np.frombuffer(r,'f4').reshape(-1,2).copy(); e=np.abs(x).max(1); k=np.argmax(e>e.max()*0.06); x=x[max(0,k-int(.004*SR)):]; _c[p]=x
    return _c[p]
def pitch(x,near):
    y=x[int(.10*SR):int(.10*SR)+32768].sum(1); y=y*np.hanning(len(y)); Y=np.abs(np.fft.rfft(y,1<<18)); f=np.fft.rfftfreq(1<<18,1/SR)
    best=None
    for o in(-12,0,12,24):
        for c in np.arange(-60,61,4):
            f0=440*2**((near+o+c/100-69)/12); s=sum(np.log(Y[int(round(f0*h/f[1]))]+Y.max()*1e-4) for h in range(1,9) if f0*h<9000)
            s2=sum(np.log(Y[int(round(f0*(h+.5)/f[1]))]+Y.max()*1e-4) for h in range(0,8) if f0*h<9000)
            if best is None or s-s2>best[0]: best=(s-s2,near+o+c/100)
    return best[1]
def bank(folder,pat,filt=None):
    B=[]
    for p in sorted(glob.glob(V+folder+'/*.wav')):
        g=re.search(pat,os.path.basename(p))
        if not g: continue
        x=load(p); B.append([m(g[1]),x,p])
    # 名前の音域は1オクターブずれていることがあるので、実測して全体のずれを決める
    ps=[pitch(b[1],b[0]) for b in B]; off=round(np.median([p-b[0] for p,b in zip(ps,B)])/12)*12
    out={}
    for p,b in zip(ps,B):
        n=b[0]+off; fine=p-n
        if abs(fine)>0.6: fine=0
        out.setdefault(n,[]).append((n+fine,b[1]/np.sqrt((b[1][:SR]**2).mean()+1e-9)*0.1))
    print(folder,'音域ずれ',off,'音数',len(out),'微調整',[round((p-b[0]-off),2) for p,b in zip(ps,B)][:6]); return out
_r={}
def put(buf,bk,t,dur,note,vol,pan=0,rel=.18,att=.0,rr=[0]):
    k=min(bk,key=lambda n:abs(n-note)); L=bk[k]; rr[0]+=1; i=rr[0]%len(L); f,x=L[i]; key=(id(x),note)
    if key not in _r:
        q=2**((note-f)/12); pos=np.arange(0,len(x)-2,q); j=pos.astype(int); fr=(pos-j)[:,None].astype('f4'); _r[key]=x[j]*(1-fr)+x[j+1]*fr
    y=_r[key]; n=min(len(y),int((dur+rel)*SR)); y=y[:n].copy(); r=min(n,int(rel*SR)); y[n-r:]*=np.linspace(1,0,r)[:,None]**1.5
    if att: a=min(n,int(att*SR)); y[:a]*=np.linspace(0,1,a)[:,None]
    s=int(t*SR); 
    if s<0: s=0
    n=min(n,N-s); y=y[:n]*vol; buf[s:s+n,0]+=y[:,0]*np.cos((pan+1)*np.pi/4)*1.41; buf[s:s+n,1]+=y[:,1]*np.sin((pan+1)*np.pi/4)*1.41
def hit(buf,path,t,vol,pan=0,semi=0,maxd=4):
    x=load(V+path); x=x/np.abs(x).max()
    if semi: pos=np.arange(0,len(x)-2,2**(semi/12)); j=pos.astype(int); x=x[j]
    n=min(len(x),int(maxd*SR)); x=x[:n].copy(); x[-2000:]*=np.linspace(1,0,min(2000,n))[:,None]; s=max(0,int(t*SR)); n=min(n,N-s)
    buf[s:s+n]+=x[:n]*vol*np.array([np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4)])*1.41
new=lambda:np.zeros((N,2),'f4')
sec=lambda bar:'I' if bar<4 else 'A' if bar<12 else 'A2' if bar<20 else 'B' if bar<28 else 'C'
# ---- 合唱 ----
lib=ctypes.CDLL('./choir.so'); FP=ctypes.POINTER(ctypes.c_float); p=lambda a:a.ctypes.data_as(FP)
nc=N//64
DYN={'I':.42,'A':.72,'A2':.88,'B':1.12,'C':.62}
def choir():
    L=np.zeros(N+64,'f4');R=np.zeros(N+64,'f4'); cnt=dict(S=10,A=9,T=9,B=8); base=dict(S=1.50,A=.86,T=.90,B=1.0); pan=dict(S=-.45,A=.40,T=-.15,B=.20)
    for pi,k in enumerate('SATB'):
        f0=np.zeros(nc,'f4');amp=np.zeros(nc,'f4');vow=np.zeros(nc,'f4'); notes=PARTS[k]
        for i,(t,d,n) in enumerate(notes):
            a=int(t*BEAT*SR/64);b=int((t+d)*BEAT*SR/64);b=min(b,nc);bar=int(t//4);s=sec(bar); lv=DYN[s]
            if s=='B' and k=='S': lv*=1.05
            if bar in(26,27): lv*=1.12
            if bar>=30: lv*=.9
            f0[a:b]=440*2**((n-69)/12)
            m_=b-a; x=np.arange(m_)*64/SR; D_=m_*64/SR
            e=(1-.55*np.exp(-x/.055))*(.86+.14*np.sin(np.pi*np.clip(x/D_,0,1)))
            if i==0 or notes[i-1][0]+notes[i-1][1]<t: e*=np.clip(x/.35,0,1)
            # 2小節ごとに息継ぎ
            if (t+d)%8==0: e*=np.clip((D_-x)/.24,0,1)**.8
            else: e*=1-.35*np.exp(-(D_-x)/.03)
            amp[a:b]=e*lv
            # 母音: 序と引きは「お〜う」、強い拍は「あ」、小節の後半は「お」
            v0={'I':1.7,'C':1.0,'A':.35,'A2':.15,'B':.0}[s]; vow[a:b]=v0+(.45 if t%4>=2 and s!='B' else 0)
        w=np.hanning(9);w/=w.sum(); 
        g=f0>0; lf=np.where(g,np.log(np.maximum(f0,1)),0)
        # 音から音へ少し滑る
        idx=np.where(g)[0]; first=idx[0]; lf[:first]=lf[first]; 
        for i in range(first+1,nc):
            if not g[i]: lf[i]=lf[i-1]
        f0=np.exp(np.convolve(np.pad(lf,24,'edge'),np.ones(49)/49*0+np.hanning(49)/np.hanning(49).sum(),'valid')).astype('f4')
        amp=np.convolve(np.pad(amp,4),w,'valid').astype('f4'); vow=np.convolve(np.pad(vow,40,'edge'),np.ones(81)/81,'valid').astype('f4')
        P_L=np.zeros(N+64,'f4');P_R=np.zeros(N+64,'f4')
        for q in range(cnt[k]):
            r=np.random.default_rng(100*pi+q); det=2**(r.normal(0,7)/1200); late=abs(r.normal(.018,.016)); pp=np.clip(pan[k]+r.uniform(-.38,.38),-.9,.9); g_=r.uniform(.8,1.1)
            lib.sing(pi,1000*pi+q+1,nc,p(f0),p(amp),p(vow),ctypes.c_float(det),ctypes.c_float(late),ctypes.c_float(g_*np.cos((pp+1)*np.pi/4)),ctypes.c_float(g_*np.sin((pp+1)*np.pi/4)),p(P_L),p(P_R))
        g_=base[k]*.085/np.sqrt((P_L[SR*20:SR*70]**2).mean()); L+=P_L*g_;R+=P_R*g_
    return np.stack([L[:N],R[:N]],1)
# ---- 弦・金管・打楽器 ----
n_=r'_([A-G]#?\d)_'
vc_sp=bank('Strings/Cello Section/spic',n_+'v2'); va_sp=bank('Strings/Viola Section/spic',n_+'v2'); vn_sp=bank('Strings/Violin Section/Spic',n_+'v2'); cb_sp=bank('Strings/Solo Contrabass/Spic',n_+'v1')
vn=bank('Strings/Violin Section/susVib',n_+'v2'); va=bank('Strings/Viola Section/susvib',n_+'v2'); vc=bank('Strings/Cello Section/susvib',n_+'v3'); cb=bank('Strings/Solo Contrabass/SusVib',n_+'v3'); vt=bank('Strings/Violin Section/Trem',n_+'v2')
hn=bank('Brass/F Horn/sus',n_+'v3'); tb=bank('Brass/Tenor Trombone/sus',n_+'v3'); tu=bank('Brass/Tuba/sus',n_+'v3')
spi=new(); sus=new(); br=new(); pc=new(); tk=new()
acc=[1,.42,.55,.88,.45,.55,.92,.5]*2
hum=lambda:rng.normal(0,.006)
near=lambda pc_,c:min((pc_%12+12*o for o in range(1,10)),key=lambda n:abs(n-c))
for bar in range(BARS):
    s=sec(bar); lv={'I':.55+.1*bar,'A':.80,'A2':.95,'B':1.1,'C':.95}[s]
    for i in range(16):
        ch=chords(bar)[i//8]; r,t3,f5=ch; t=(bar*4+i/4)*BEAT; q=i%8
        c0=near(r,48); pat=[c0,c0,c0-1,c0,c0+f5,c0,c0+t3,c0][q]
        put(spi,vc_sp,t+hum(),.13,pat,lv*acc[i]*.95,.25,.09)
        if s!='I' or bar>=2: put(spi,va_sp,t+hum(),.12,near(r+f5,57) if q in(0,3,6) else near(r,57)-(1 if q==2 else 0),lv*acc[i]*.62,.1,.09)
        if s in('A2','B','C'):
            u=near(r,69); pv=[u+t3,u,u+t3,u+f5,u,u+t3,u+f5,u][q]; put(spi,vn_sp,t+hum(),.11,pv,lv*acc[i]*(.50 if s=='A2' else .62),-.35,.08)
        if i%2==0: put(spi,cb_sp,t+hum(),.2,near(r,36),lv*(.9 if i in(0,6,12) else .5),.35,.12)
        # 秒針: 八分ごとの乾いた音
        if i%2==0: hit(tk,'VSCO 1 Percussion/drums/snare/drum1/snare1_click%s.wav'%['','2','3','4'][(i//2)%4],t,(.17 if i%4==0 else .11)*(1.1 if s in'I C' else .75),.3 if i%4 else -.3,maxd=.3)
    t0=bar*4*BEAT
    # 大太鼓: 序とAは鼓動、A'から3+3+2
    if s in('I','A'):
        for b_,v_ in((0,.62),(.75,.36))+(((2,.5),(2.75,.3)) if s=='A' else ()): hit(pc,'Percussion/BDrumNewhit_v5_rr%d_Sum.wav'%(1+int(b_>0)),t0+b_*BEAT,v_*(.8+.05*(bar%4)))
    else:
        for b_,v_ in((0,.9),(1.5,.55),(3,.65))+(((2.25,.4),(3.5,.5)) if s=='B' else ()): hit(pc,'VSCO 1 Percussion/drums/other/ethnic/giant/mallet/EthnicLargeMallet_hit_%s.wav'%('ff_1' if b_==0 else 'f_1'),t0+b_*BEAT,v_*(.62 if s=='A2' else .8 if s=='B' else .55),.1)
    if bar in(4,12,20,26,28): hit(pc,'Percussion/BDrumNewhit_v7_rr1_Sum.wav',t0,.95)
# 合唱を支える弦（旋律は第1バイオリンが1オクターブ上でも重ねる）
for k,bk,g_,pn in(('S',vn,.66,-.4),('A',va,.42,.1),('T',vc,.45,.25),('B',vc,.42,.3)):
    for t,d,n in PARTS[k]:
        s=sec(int(t//4)); l={'I':.5,'A':.62,'A2':.85,'B':1.1,'C':.7}[s]
        put(sus,bk,t*BEAT-.03,d*BEAT,n,g_*l,pn,.28,.07)
        if k=='S' and s in('A2','B'): put(sus,vn,t*BEAT-.03,d*BEAT,n+12,.30*l,-.5,.28,.08)
        if k=='B': put(sus,cb,t*BEAT-.03,d*BEAT,n-12,.5*l,.4,.25,.05)
        if k=='B' and s in('A2','B'): put(br,tu,t*BEAT,d*BEAT,n-12 if n>=45 else n,(.20 if s=='A2' else .42),.2,.2,.04); put(br,tb,t*BEAT,d*BEAT,n,(.16 if s=='A2' else .36),.3,.2,.04)
        if k in'TA' and s=='B': put(br,hn,t*BEAT,d*BEAT,n if n<=67 else n-12,.34 if k=='T' else .24,-.25,.22,.05)
        if k=='T' and s=='A2': put(br,hn,t*BEAT,d*BEAT,n,.22,-.25,.22,.06)
# 不安: 序と引きの高い震え（半音でぶつかる A と Bb）
for bar in list(range(0,4))+list(range(28,32)):
    put(sus,vt,bar*4*BEAT,4*BEAT,81,.16+.03*(bar%4),-.6,.4,.5); put(sus,vt,bar*4*BEAT,4*BEAT,82 if bar%4 in(1,3) else 77,.13+.03*(bar%4),-.2,.4,.5)
# ティンパニ: 実測の音程から根音へ
TP=[]
for i in range(1,6):
    f='Percussion/Timpani/Timpani%d_Hit_v3_rr1_Sum.wav'%i; x=load(V+f)[int(.12*SR):int(1.2*SR)].sum(1); Y=np.abs(np.fft.rfft(x*np.hanning(len(x)),1<<18)); fr=np.fft.rfftfreq(1<<18,1/SR); g=(fr>60)&(fr<230); TP.append((12*np.log2(fr[g][Y[g].argmax()]/440)+69,f,'Percussion/Timpani/Rolls/Timpani%d_Roll_v%d_rr1_Sum.wav'%(i,4 if i==5 else 5)))
print('ティンパニ',[round(x[0],1) for x in TP])
def timp(t,pc_,vol,roll=0):
    tgt,f=min(((near(pc_,x[0]),x) for x in TP),key=lambda z:abs(z[0]-z[1][0])); hit(pc,f[2] if roll else f[1],t,vol,-.1,tgt-f[0],roll or 3)
for bar in range(12,28):
    r=chords(bar)[0][0]; timp(bar*4*BEAT,r,.5 if bar<20 else .75)
    if bar>=20: timp((bar*4+3)*BEAT,chords(bar)[1][0],.42)
for bar in(11,19,27): 
    if bar!=27: timp(bar*4*BEAT,9,.55,4*BEAT)
timp(30*4*BEAT,4,.35,4*BEAT); timp(31*4*BEAT,9,.5,4*BEAT)
ch=choir()
def ir(sec_,lp,seed):
    r=np.random.default_rng(seed); n=int(sec_*1.2*SR); t=np.arange(n)/SR; x=r.normal(size=(n,2)); hi=sosfilt(butter(2,lp,output='sos',fs=SR),x,axis=0); lo=sosfilt(butter(2,600,output='sos',fs=SR),x,axis=0)
    y=hi*(10**(-3*t/(sec_*.62)))[:,None]+lo*1.2*(10**(-3*t/sec_))[:,None]; y=sosfilt(butter(2,160,'high',output='sos',fs=SR),y,axis=0); y[:int(.022*SR)]=0; return (y/np.sqrt((y**2).sum(0))).astype('f4')
H=ir(3.4,5200,3)
def wet(x,a): return np.stack([fftconvolve(x[:,c],H[:,c])[:N] for c in(0,1)],1).astype('f4')*a
rms=lambda x:20*np.log10(np.sqrt((x[int(LOOP*.35*SR):int(LOOP*.86*SR)]**2).mean())+1e-9)
def lev(x,db): return x*10**((db-rms(x))/20)
st={'合唱':lev(ch,-17.5),'刻み':lev(spi,-25),'弦':lev(sus,-24.5),'金管':lev(br,-25.5),'太鼓':lev(pc,-23.5),'秒針':lev(tk,-41)}
W={'合唱':.62,'刻み':.30,'弦':.50,'金管':.50,'太鼓':.35,'秒針':.25}
mix=sum(st[k]*(.82 if k=='合唱' else 1)+wet(st[k],W[k]) for k in st)
hi=sosfilt(butter(1,3200,'high',output='sos',fs=SR),mix,axis=0); mix=mix+hi*.95   # 高い側を開く
mix=sosfilt(butter(2,34,'high',output='sos',fs=SR),mix,axis=0)
for k in st: print(k,round(rms(st[k]),1))
g=.62/np.quantile(np.abs(mix),.9995); mix=np.tanh(mix*g*1.15)/np.tanh(1.15)*.93
mix[-int(.4*SR):]*=np.linspace(1,0,int(.4*SR))[:,None]
# 序（はじめの4小節）と引きを持ち上げる。低い声だけで始まるので、スマホのスピーカーでは無音に聞こえるため
_b=4*BEAT*SR; _db=np.interp(np.arange(len(mix)),[0,3.3*_b,4*_b,27.9*_b,28.3*_b,31.5*_b,32*_b,34*_b],[5,5,0,0,2.5,2.5,0,0]); mix=mix*(10**(_db/20))[:,None]
mix=np.where(np.abs(mix)>.8,np.sign(mix)*(.8+.15*np.tanh((np.abs(mix)-.8)/.15)),mix)
np.save('mix.npy',mix.astype('f4')); (mix.astype('f4')).tofile('mix.f32')
np.stack([st['合唱'][:,0],st['合唱'][:,1]],1).astype('f4').tofile('choir.f32')
print('ループ',LOOP,'全体',N/SR,'最大',np.abs(mix).max()); 
print('区間ごとの音量',[round(20*np.log10(np.sqrt((mix[int(a*4*BEAT*SR):int((a+4)*4*BEAT*SR)]**2).mean())),1) for a in range(0,32,4)])
