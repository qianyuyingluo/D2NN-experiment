"""Independent CPU reference, compare actual GPU exports using the full complex wave."""
import sys
from pathlib import Path
from PIL import Image
import numpy as np
from scipy import fft
from scipy.sparse import csr_matrix
root=Path(sys.argv[1])
n=4096
wave=.000532
pitch=.008
x=np.arange(n)-(n-1)/2
def cis(t):
    return np.exp(2j*np.pi*t).astype(np.complex64)
def source(case):
    u=np.zeros((n,n),np.complex64)
    u[1508:2588,1088:3008]=cis(np.asarray(Image.open(root/case/'phase_1920x1080.png'))/256.)
    return u
def chirp(u,c):
    k=cis(x*x*c)
    return u*k*k[:,None]
def advance(u,p,z):
    q=fft.fftfreq(n,p)*wave
    expanded=z*wave/(n*p)
    scaled=expanded>p
    spec=fft.fft2(u,workers=6)
    for j in range(0,n,128):
        v=q[j:j+128,None]
        a=v*v+q*q
        b=np.sqrt(1-a)
        phase=b-1
        if scaled:phase+=a/2
        mask=z*np.maximum(abs(v),abs(q))*(1/b-int(scaled))<=n*p/2
        spec[j:j+128]*=cis(phase*z/wave)*mask
    u=fft.ifft2(spec,workers=6)
    if not scaled:return u,p
    # Half-pixel-centred transform via fftshift and two half-frequency ramps.
    u=chirp(u,p*p/(2*wave*z))
    s=cis(-np.arange(n)*.5/n)
    u=fft.fftshift(fft.fft2(fft.ifftshift(u*s*s[:,None]),workers=6))*s*s[:,None]/n
    return chirp(u,expanded*expanded/(2*wave*z)),expanded
def verify(case,u,p,z,width=70,auto=True):
    params=dict(s.split('=',1) for s in (root/case/'parameters.txt').read_text('utf-8-sig').splitlines())
    field,step=advance(u,p,z)
    assert abs(float(params['angular_span_mm'])-n*step)<1e-6
    assert int(params['last_segment_mm'])==z
    assert float(params['screen_width_mm'])==width and params['screen_auto']==str(auto)
    assert abs(float(params['screen_pixel_mm'])-width/512)<1e-8
    # Integrate piecewise-constant samples over each detector bin independently.
    pitchOut=width/(512*step)
    footprint=max(pitchOut,1)
    centers=(np.arange(512)[:,None]-255.5)*pitchOut+n/2
    diff=np.arange(n)[None,:]+.5-centers
    weights=csr_matrix(np.clip((footprint+1)*.5-abs(diff),0,1)/footprint)
    intensity=(weights@(weights@(abs(field)**2)).T).T[::-1,::-1]
    expected=255*intensity/intensity.max()
    obs=np.array(Image.open(root/case/'screen_intensity.png'))
    rms=np.mean((obs-expected)**2)**.5
    corr=np.corrcoef(obs.ravel(),expected.ravel())[0,1]
    print(case,'normalized 8-bit RMSE',round(float(rms),3),'corr',round(float(corr),6),flush=True)
    assert rms<1 and corr>.999,case
if __name__=='__main__':
    base=source('rings')
    verify('rings',base,pitch,1000)
    verify('far',base,pitch,25000,510)
    verify('farWide',base,pitch,25000,1000,False)
    lens,p=advance(base,pitch,500)
    lens=chirp(lens,-p*p/(2*wave*500))
    verify('smallSide',lens,p,500,10,False)
    verify('wideSide',lens,p,500,1000,False)
    for name in ('far','farWide','smallSide','wideSide'):
        assert np.array_equal(source(name),base)
    for name,mm in [('before',400),('focus',500),('after',600)]:
        assert np.array_equal(source(name),base)
        verify(name,lens,p,mm)
    digital=source('digital')
    assert np.array_equal(digital,source('digBefore'))
    verify('digBefore',digital,pitch,400)
    verify('digital',digital,pitch,750)
