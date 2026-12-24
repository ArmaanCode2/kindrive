import json,sys
rows=json.load(open(sys.argv[1])); by={}
for r in rows: by.setdefault((r['place'],r['view'],r['w'],r['hour']),{})['old' if r['old'] else 'new']=r
def cars(r,far): 
    c=[x['p80'] for x in r['cars'] if (x['ahead']<90)==(not far)]
    return (min(c) if c else float('nan'))
def line(r,k): return r['lines'].get(k,{}).get('dL',float('nan'))
print('place view weather hour | road L old new | line@12-ish old new | line@50 old new | worst car<90 old new | >=90 old new | meanL | chroma | dark')
for k,v in by.items():
    if len(v)<2: continue
    o,n=v['old'],v['new']; f=lambda x:f'{x:5.1f}'
    near=[q for q in ('12','25') if q in o['lines']][:1]; near=near[0] if near else '12'
    rd=lambda r:r['lines'].get(near,{}).get('road',float('nan'))
    flag=''.join(['*' if line(n,near)<20 else '', '!' if cars(n,0)<12 or cars(n,1)<9 else ''])
    print(k[0][:6],k[1][:5],f'{k[2]:6} {k[3]:5}','|',f(rd(o)),f(rd(n)),'|',f(line(o,near)),f(line(n,near)),'|',f(line(o,'50')),f(line(n,'50')),'|',f(cars(o,0)),f(cars(n,0)),'|',f(cars(o,1)),f(cars(n,1)),'|',f(o['meanL']),f(n['meanL']),'|',f(o['chroma']),f(n['chroma']),'|',n['dark'],flag)
