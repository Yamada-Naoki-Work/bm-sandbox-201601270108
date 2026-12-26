# Xcode プロジェクトを、手元の Mac で自分の Apple ID を選ぶだけの形にする
import sys,re,os,shutil,plistlib,glob
d=sys.argv[1]; p=glob.glob(d+'/*.xcodeproj/project.pbxproj')[0]; s=open(p).read()
s=s.replace('"Apple Distribution"','"Apple Development"').replace('DEVELOPMENT_TEAM = ABCDE12345;','DEVELOPMENT_TEAM = "";'); s=re.sub(r'\n\s*DevelopmentTeam = ABCDE12345;','',s); assert 'ABCDE12345' not in s
open(p,'w').write(s)
for x in glob.glob(d+'/*.xcframework'):
    q=x+'/Info.plist'; i=plistlib.load(open(q,'rb')); keep=[l for l in i['AvailableLibraries'] if l.get('SupportedPlatform')=='ios' and l['LibraryIdentifier']=='ios-arm64']
    if not keep: continue  # visionOS 用など。iPhone のビルドでは使われない
    for l in i['AvailableLibraries']:
        if l not in keep: shutil.rmtree(x+'/'+l['LibraryIdentifier'],ignore_errors=True)
    i['AvailableLibraries']=keep; plistlib.dump(i,open(q,'wb'))
