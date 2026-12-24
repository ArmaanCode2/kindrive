# How far away the worst seen unlit car is seen, by the measured pictures: for each place and light the farthest car that stands out by 10 steps with no nearer one below it.
import json,sys
for tier,f in (('High','nhigh2'),('Low','nlow2'),('High no lamps','ohigh'),('Low no lamps','olow')):
    try: rows=[r for r in json.load(open(f'temp/tools/out/moods/{f}/rows.json')) if r['place']!='mountain']
    except OSError: continue
    for w in ('clear','rain','storm'):
        for lim in (5,10):
            o={}
            for which in (True,False):
                cars=sorted((c['ahead'],c['p80']) for r in rows if r['w']==w and r['old']==which for c in r['cars'])
                far=0
                for d in range(15,301,5):
                    near=[p for a,p in cars if d-15<=a<d+15]
                    if not near: continue
                    if min(near)>=lim: far=d
                    else: break
                o[which]=(far,len(cars))
            e={}
            for which in (True,False):
                e[which]=[]
                for d in ('25','50','80','120'):
                    v=[r['lines'][d]['dL'] for r in rows if r['w']==w and r['old']==which and d in r['lines']]
                    e[which].append(round(sum(v)/len(v),1) if v else None)
            print(tier,w,'steps',lim,'| unlit car seen to m: before',o[True],'after',o[False],'| line contrast 25/50/80/120 m before',e[True],'after',e[False])
