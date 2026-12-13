import sys
from pathlib import Path
from PIL import Image, ImageChops
root = Path(sys.argv[1])
def compare(a,b):
    with Image.open(a) as l,Image.open(b) as r:
        assert l.size==r.size and l.mode==r.mode=='L', (a,b,l.mode,r.mode)
        assert ImageChops.difference(l,r).getbbox() is None, (a,b)
for case in ('rings','portrait','p200','large','inv'):
    for key in ('target','phase_tile','phase_1920x1080','fourier_preview'):
        f=Path(case)/(key+'.png')
        compare(root/f,root/'old'/f)
    print(case, '4 images match')
compare(root/'saved.png',root/'rings'/'phase_1920x1080.png')
print('save matches')

import numpy as np
for name in ('phase_tile.png','phase_1920x1080.png','fourier_preview.png'):
    compare(root/'restore'/name,root/'rings'/name)
compare(root/'physical'/'phase_1920x1080.png',root/'rings'/'phase_1920x1080.png')
for case in ('physical','digital','digital200'):
    folder=root/case
    params=dict(line.split('=',1) for line in (folder/'parameters.txt').read_text('utf-8-sig').splitlines())
    n,levels,f,nm=[int(params[k]) for k in ('period','levels','focal_mm','wavelength_nm')]
    digital=case.startswith('digital')
    assert int(params['slm_to_screen_mm'])==f+(0 if digital else 350)
    assert abs(float(params['order_spacing_mm'])-nm*f/8000/n)<1e-10
    panel=np.array(Image.open(folder/'phase_1920x1080.png'))
    tile=np.array(Image.open(folder/'phase_tile.png'))
    y,x=np.ogrid[:1080,:1920]
    base=tile[(y-540+n//2)%n,(x-960+n//2)%n]
    q=((x-959.5)**2+(y-539.5)**2)*(8e-6**2)/(2*nm*1e-9*f*1e-3)
    expected=(base.astype(int)+np.floor(.5-q*levels).astype(int)*(256//levels))%256 if digital else base
    assert np.array_equal(expected,panel), (case,np.count_nonzero(panel!=expected))
    # Full zero-padded FFT, independent of the C++ folded order calculation.
    field=np.exp(2j*np.pi*(panel/256+(q if digital else 0)))
    sy,sx=(1080+n-1)//n,(1920+n-1)//n
    orders=np.fft.ifft2(field[::-1],s=(sy*n,sx*n),axes=(0,1))[::sy,::sx]
    intensity=abs(np.fft.fftshift(orders)[::-1])**2
    expected=np.rint(255*intensity/intensity.max()).astype('uint8')
    assert np.array_equal(expected,np.array(Image.open(folder/'fourier_preview.png'))),case
    print(case, 'full panel & independent FFT match')
