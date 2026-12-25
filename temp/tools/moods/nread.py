import json,sys
d=json.load(open(sys.argv[1]))
B=[(20,50),(50,90),(90,130),(130,170),(170,230),(230,320)]
for k,v in d.items():
    print('==',k,{r:v[r]['at'] for r in v})
    for r in v:
        g=v[r]
        if 'brake' in g:
            o=[]
            for a,b in B:
                c=[x for x in g['brake'] if a<=x[0]<b]
                if c: o.append(f"{a}-{b}m: change min {min(x[1] for x in c):.0f} med {sorted(x[1] for x in c)[len(c)//2]:.0f}, px {sorted(x[2] for x in c)[len(c)//2]}, red px {sorted(x[3] for x in c)[len(c)//2]}>{sorted(x[4] for x in c)[len(c)//2]}")
            print(f'{r:8} brake',' | '.join(o))
        if 'read' in g:
            c=g['read']['cars']; print(f'{r:8} cars worst',[(a,min([x[1] for x in c if a<=x[0]<b] or [-1])) for a,b in B],'lines dL',{n:x[0] for n,x in g['read']['lines'].items()})
        if 'wreck' in g: print(f'{r:8} UNLIT cars', g['wreck']['cars'])
        if 'pass' in g: print(f'{r:8} pass [m past lamp, rear, roof, road]',sorted(g['pass']))
        if 'colours' in g: print(f'{r:8} colours',g['colours'])
