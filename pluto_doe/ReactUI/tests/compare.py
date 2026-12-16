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

def gray(case,kind):
    return np.array(Image.open(root/case/(kind+'.png')),dtype=int)
for kind in ('phase_1920x1080','phase_tile','fourier_preview','screen_intensity'):
    assert np.array_equal(gray('digital200',kind),gray('blazeOff',kind)),kind
for case,period in [('p4plus',4),('p4minus',-4),('p2both',2),('p4physical',4),('p4free',4)]:
    tile=gray(case,'phase_tile')
    assert np.array_equal(tile,gray('digital200','phase_tile'))
    base=gray('digital200','phase_1920x1080') if case not in ('p4physical','p4free') else tile[(y-540+n//2)%n,(x-960+n//2)%n]
    assert np.array_equal(gray(case,'phase_1920x1080'),(base+x*(256//period))%256),case
    assert 'blaze_increment_gray='+str(256//period)+'\n' in (root/case/'parameters.txt').read_text('utf-8-sig')
    if case not in ('p4physical','p4free'):
        assert np.array_equal(gray(case,'fourier_preview'),np.roll(gray('digital200','fourier_preview'),-n//period,axis=1))
        assert not np.array_equal(gray(case,'screen_intensity'),gray('digital200','screen_intensity'))
    print(case,'blaze OK')

for p in (8,16,32):
    for sign,label in [(1,'plus'),(-1,'minus')]+([(1,'free')] if p==32 else []):
        case=f'p{p}{label}'
        base=gray('digital200','phase_1920x1080') if label!='free' else tile[(y-540+n//2)%n,(x-960+n//2)%n]
        panel=gray(case,'phase_1920x1080')
        assert np.array_equal(panel,(base+sign*x*(256//p))%256),case
        assert np.array_equal(gray(case,'phase_tile'),tile)
        grid=int(np.lcm(n,p))
        params=(root/case/'parameters.txt').read_text('utf-8-sig')
        assert f'fourier_grid_px={grid}\n' in params and f'blaze_increment_gray={sign*256//p}\n' in params
        field=np.exp(2j*np.pi*(panel/256+(q if label!='free' else 0)))
        sy,sx=(1080+grid-1)//grid,(1920+grid-1)//grid
        orders=np.fft.ifft2(field[::-1],s=(sy*grid,sx*grid),axes=(0,1))[::sy,::sx]
        intensity=abs(np.fft.fftshift(orders)[::-1])**2
        assert np.array_equal(gray(case,'fourier_preview'),np.rint(255*intensity/intensity.max())),case
        print(case,'phase and independent Fourier grid OK')
