import sys, numpy as np
from PIL import Image
d0=sys.argv[1]
for d in (3,5,8,12,16,20):
    r=[]
    for on in (1,0):
        f=[np.asarray(Image.open(f'{d0}/{d}-{on}-{k}.png').convert('L')).astype(float) for k in range(5)]
        diff=[np.abs(f[i+1]-f[i]) for i in range(4)]
        r.append((np.mean(diff), np.mean([np.percentile(x,99) for x in diff])))
    print(d,'m: mean change with %.2f without %.2f; strongest 1%% with %.1f without %.1f'%(r[0][0],r[1][0],r[0][1],r[1][1]))
