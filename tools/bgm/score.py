# 東京ステージの曲。ニ短調、4/4、92。小節ごとに [音.拍] を並べる
import re
BPM=92; BEAT=60/BPM; BARS=32
P={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def m(n):
    x=re.match(r'([A-G])([#b]?)(-?\d)$',n); return 12*(int(x[3])+1)+P[x[1]]+{'#':1,'b':-1,'':0}[x[2]]
# 0-3 序 / 4-11 A / 12-19 A' / 20-27 B（頂点） / 28-31 引き（次の周へ）
S=['-4','-4','-4','-4',
 'A4.2 Bb4 A4','F4.3 G4','Bb4.2 A4 G4','A4.4','D5.2 C5 A4','Bb4.3 A4','G4.2 F4 E4','E4.2 C#4.2',
 'A4.2 Bb4 A4','F4.3 G4','Bb4.2 A4 G4','A4.4','D5.2 E5 F5','F5.3 D5','Bb4.2 A4 G4','A4.2 C#5.2',
 'D5.3 E5','E5.2 D5 C5','D5.3 C5','C5.2 A4.2','Bb4.2 C5 D5','F5.2 E5 D5','Eb5.2 D5 Bb4','C#5.4',
 'D5.4','F4.4','G4.2 F4.2','E4.4']
A=['F4.4','F4.4','E4.4','E4.4',
 'F4.2 G4 F4','D4.3 D4','G4.2 F4 D4','E4.4','A4.2 F4 F4','F4.3 F4','E4.2 D4 D4','C#4.2 A3.2',
 'F4.2 G4 F4','D4.3 Eb4','G4.2 F4 D4','F4 E4.3','A4.2 C5 C5','D5.3 Bb4','G4.2 F4 D4','E4.2 A4.2',
 'A4.3 C5','C5.2 G4 G4','Bb4.3 A4','A4.2 F4.2','G4.2 A4 Bb4','D5.2 C5 A4','Bb4.2 Bb4 G4','A4.2 G4.2',
 'A4.2 F4.2','D4.4','D4.4','D4.2 C#4.2']
T=['A3.4','Bb3.4','Bb3.4','A3.4',
 'D4.2 F4.2','D4.2 Bb3.2','D4.2 D4.2','D4.2 C#4.2','F4.2 C4.2','D4.4','Bb3.2 Bb3.2','A3.2 G3.2',
 'D4.2 F4.2','D4.2 Bb3.2','D4.2 D4.2','D4.2 C#4.2','F4.2 G4 A4','F4.4','D4.2 D4.2','D4 C#4 E4.2',
 'F4.3 G4','G4.2 E4.2','F4.4','F4.2 C4.2','D4.2 D4.2','A4.2 G4 F4','G4.2 G4 Eb4','E4.4',
 'D4.4','Bb3.4','Bb3.4','A3.4']
B=['D3.4','D3.4','D3.4','C#3.4',
 'D3.2 C3.2','Bb2.4','G2.2 Bb2.2','A2.2 C#3.2','D3.2 F3.2','Bb2.4','E3.2 G2.2','A2.4',
 'D3.2 C3.2','Bb2.4','G2.2 Bb2.2','A2.2 C#3.2','D3.2 C3 F3','Bb2.4','G2.2 Bb2.2','A2.4',
 'D3.3 C3','C3.4','Bb2.4','A2.4','G2.4','F3.2 C3 D3','Eb3.2 Bb2.2','A2.4',
 'D3.4','D3.4','E3.2 G2.2','A2.4']
# 弦の刻みに使う和音（小節の前半・後半）: 根音, 三度, 五度（半音）
CH=['Dm','Bb/D','Eo/D','A/C#','Dm','Bb','Gm','A','Dm|F','Bb','Eo|Gm','A','Dm','Bb','Gm','A','Dm|F','Bb','Gm','A','Dm','C','Bb','F/A','Gm','F|Dm','Eb','A','Dm','Bb/D','Eo|Gm','A']
Q={'Dm':(2,3,7),'Bb':(10,4,7),'Gm':(7,3,7),'A':(9,4,7),'F':(5,4,7),'C':(0,4,7),'Eb':(3,4,7),'Eo':(4,3,6)}
def chords(bar):
    c=CH[bar].split('|'); c=[x.split('/')[0] for x in c]; return (Q[c[0]],Q[c[-1]])
def parse(part):
    out=[]
    for b,s in enumerate(part):
        t=b*4.0
        if s.startswith('-'): continue
        for tok in s.split():
            n,_,d=tok.partition('.'); d=float(d or 1); out.append((t,d,m(n))); t+=d
        assert abs(t-(b+1)*4)<1e-6,(b,s)
    return out
PARTS=dict(S=parse(S),A=parse(A),T=parse(T),B=parse(B))
if __name__=='__main__':
    # 和声の点検: 半音のぶつかり・声部の交差・並達でない5度8度
    ks='SATB'
    def at(p,t):
        for a,d,n in PARTS[p]:
            if a<=t<a+d: return n
    pv=None
    for i in range(0,BARS*4):
        v=[at(k,i) for k in ks]; w=[x for x in v if x]
        for a in range(len(w)-1):
            if w[a]<w[a+1]: print('交差',i//4,i%4,v)
        for a in range(4):
            for b in range(a+1,4):
                if v[a] and v[b]:
                    d=(v[a]-v[b])%12
                    if d in(1,11): print('半音',i//4,i%4,ks[a]+ks[b],v)
                    if pv and pv[a] and pv[b] and d in(0,7) and (pv[a]-pv[b])%12==d and v[a]!=pv[a] and v[b]!=pv[b]: print('平行',d,i//4,i%4,ks[a]+ks[b])
        pv=v
