"""MNIST inline hologram -> phase-only D2NN -> bright digit image.

Open this file in IDLE and press F5. No project-local imports are required.
Dependencies: torch, torchvision, numpy, matplotlib.
Training and optical propagation are on CUDA when available. Images are synthetic.
"""
from pathlib import Path
import csv
import json
import math
import time
from dataclasses import dataclass, asdict

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
from torchvision.datasets import MNIST
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.font_manager import FontProperties
from matplotlib.patches import Rectangle, FancyArrowPatch

# ================= IDLE / F5 settings =================
SEED = 42
TEST_SEED = 20261203         # independent random draw; never choose by reconstruction quality
TRAIN_SAMPLES = 50000        # from the official 60,000-image training split
VALIDATION_SAMPLES = 500     # from the remaining training images, not the test split
TEST_SAMPLES = 3             # from the official 10,000-image test split
EPOCHS = 20                  # one epoch visits all 50,000 training images
BATCH_SIZE = 64
LEARNING_RATE = 0.01
PRINT_EVERY_BATCHES = 100    # also print at the end of every epoch
EFFICIENCY_WEIGHT = 0.2
DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'
RESUME = True               # resume output/latest.pt after an interruption
TEST_ONLY = False           # load existing weights and redraw the same test samples

# Lengths in metres. These settings define a NEW, independent optical system.
WAVELENGTH = 640e-9
PHASE_PIXELS = 64            # 64 x 64 independent phase cells per plate
PHASE_PITCH = 8e-6           # physical width of one phase cell
SAMPLES_PER_PIXEL = 2        # each phase cell is a constant-phase 2 x 2 sample block
WINDOW_FACTOR = 2           # FFT window / physical plate width
LAYERS = 5
OBJECT_SAMPLES = 56          # resized MNIST occupies 56 x 56 propagation samples
OBJECT_CONTRAST = 0.9        # amplitude transmittance t = 1 - contrast * MNIST
RECORD_DISTANCE = 3e-3       # object -> recording camera
SEGMENT_DISTANCE = 2e-3      # hologram -> plate1, between plates, last plate -> screen
ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / 'data'
OUTPUT_DIR = ROOT / 'output'
# ======================================================


@dataclass
class Config:
    seed: int = SEED
    test_seed: int = TEST_SEED
    train_samples: int = TRAIN_SAMPLES
    validation_samples: int = VALIDATION_SAMPLES
    test_samples: int = TEST_SAMPLES
    epochs: int = EPOCHS
    batch_size: int = BATCH_SIZE
    lr: float = LEARNING_RATE
    print_batches: int = PRINT_EVERY_BATCHES
    efficiency_weight: float = EFFICIENCY_WEIGHT
    wavelength: float = WAVELENGTH
    phase_pixels: int = PHASE_PIXELS
    phase_pitch: float = PHASE_PITCH
    samples_per_pixel: int = SAMPLES_PER_PIXEL
    window_factor: int = WINDOW_FACTOR
    layers: int = LAYERS
    object_samples: int = OBJECT_SAMPLES
    object_contrast: float = OBJECT_CONTRAST
    record_distance: float = RECORD_DISTANCE
    segment_distance: float = SEGMENT_DISTANCE


def sync(device):
    if torch.device(device).type == 'cuda':
        torch.cuda.synchronize(device)


def center(x, n):
    a = (x.shape[-1] - n) // 2
    return x[..., a:a+n, a:a+n]


def pad_to(x, n):
    a = (n - x.shape[-1]) // 2
    return F.pad(x, (a, a, a, a))


def transfer(n, dx, wavelength, distance):
    """Band-limited angular spectrum; double precision kernel, complex64 fields.

    A global carrier phase is removed; it cannot affect any intensity here.
    Padding limits, but does not prove elimination of, periodic boundary errors.
    """
    f = torch.fft.fftfreq(n, d=dx, dtype=torch.float64)
    fy, fx = torch.meshgrid(f, f, indexing='ij')
    kz2 = wavelength**-2 - fx.square() - fy.square()
    kz = kz2.clamp_min(0).sqrt()
    half = n * dx / 2
    valid = (kz2 > 0) & (abs(distance)*fx.abs() <= half*kz) & (abs(distance)*fy.abs() <= half*kz)
    return (torch.exp(2j*math.pi*distance*(kz - 1/wavelength))*valid).to(torch.complex64)


def propagate(field, kernel):
    return torch.fft.ifft2(torch.fft.fft2(field) * kernel)


class HologramPhysics(nn.Module):
    """Transparent background supplies the unscattered inline reference wave."""
    def __init__(self, cfg):
        super().__init__()
        self.cfg = cfg
        self.active = cfg.phase_pixels * cfg.samples_per_pixel
        self.n = self.active * cfg.window_factor
        self.dx = cfg.phase_pitch / cfg.samples_per_pixel
        if not (0 < cfg.object_samples <= self.active and (self.n-cfg.object_samples) % 2 == 0):
            raise ValueError('OBJECT_SAMPLES must fit the plate and have matching parity.')
        if (self.n-self.active) % 2 or not (0 < cfg.object_contrast <= 1):
            raise ValueError('Invalid grid parity / object contrast.')
        self.register_buffer('record_kernel', transfer(self.n,self.dx,cfg.wavelength,cfg.record_distance))

    @torch.no_grad()
    def forward(self, images):
        digit = F.interpolate(images[:,None].float()/255, size=(self.cfg.object_samples,)*2,
                              mode='bilinear', align_corners=False)[:,0]
        # t=1-C*digit on an infinite transparent background. Propagate only the
        # compact perturbation, then add the analytic plane-wave reference.
        perturbation = pad_to(-self.cfg.object_contrast*digit, self.n)
        recorded_field = 1 + propagate(perturbation, self.record_kernel)
        hologram = center(recorded_field.abs().square(), self.active)
        # A calibrated amplitude modulator has t_H=H/max(H). This is NOT sqrt(H).
        # Uniform incident illumination over the loader has discrete power 1.
        amplitude_transmittance = hologram / hologram.amax((-2,-1),keepdim=True).clamp_min(1e-12)
        incident = pad_to(amplitude_transmittance / self.active, self.n).to(torch.complex64)
        # The desired output is a bright map of absorption contrast (MNIST),
        # NOT the object's transmitted intensity (1-C*digit)^2.
        return incident, digit, hologram


class D2NN(nn.Module):
    def __init__(self, cfg):
        super().__init__()
        self.cfg = cfg
        self.active = cfg.phase_pixels * cfg.samples_per_pixel
        self.n = self.active * cfg.window_factor
        self.phase = nn.Parameter(torch.randn(cfg.layers,cfg.phase_pixels,cfg.phase_pixels)*0.1)
        self.register_buffer('kernel',transfer(self.n,cfg.phase_pitch/cfg.samples_per_pixel,
                                             cfg.wavelength,cfg.segment_distance))

    def forward(self, incident):
        # The first propagation gap is included, just like all later gaps.
        field = propagate(incident, self.kernel)
        for phase in self.phase:
            expanded = phase.repeat_interleave(self.cfg.samples_per_pixel,0).repeat_interleave(self.cfg.samples_per_pixel,1)
            field = pad_to(center(field,self.active)*torch.exp(1j*expanded),self.n)
            field = propagate(field,self.kernel)
        return field.abs().square()


def objective(intensity, target, cfg):
    roi = center(intensity,cfg.object_samples)
    power = roi.sum((-2,-1))
    p = roi / power[:,None,None].clamp_min(1e-20)
    q = target / target.sum((-2,-1),keepdim=True).clamp_min(1e-20)
    shape = (p-q).square().sum((-2,-1)) / q.square().sum((-2,-1)).clamp_min(1e-20)
    # Efficiency denominator is power BEFORE the hologram amplitude loader (=1).
    return shape + cfg.efficiency_weight*(1-power), shape, power


def load_mnist():
    # Reuse an existing local cache when available, otherwise download official data.
    candidates = [DATA_DIR, ROOT.parent/'0-9classifier'/'data', ROOT.parent/'data']
    location = next((p for p in candidates if (p/'MNIST'/'raw'/'train-images-idx3-ubyte').exists()), DATA_DIR)
    print(f'MNIST data: {location}',flush=True)
    return MNIST(location,train=True,download=True), MNIST(location,train=False,download=True)


@torch.no_grad()
def evaluate(model, physics, images, cfg, device):
    total = torch.zeros(3,device=device)
    for chunk in images.split(cfg.batch_size):
        incident,target,_ = physics(chunk.to(device))
        terms = objective(model(incident),target,cfg)
        total += torch.stack([v.sum() for v in terms])
    return (total/len(images)).cpu().tolist()


def atomic_checkpoint(path, state):
    tmp = path.with_suffix('.tmp')
    torch.save(state,tmp)
    tmp.replace(path)


def write_history(out, history):
    with (out/'history.csv').open('w',newline='',encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow(['epoch','train_loss','train_shape_nmse','train_efficiency',
                         'val_loss','val_shape_nmse','val_efficiency','epoch_seconds','total_seconds'])
        writer.writerows(history)


def plot_path(cfg,out):
    """The apparatus actually simulated, not a photo or ray tracing result."""
    font_path = Path('C:/Windows/Fonts/msyh.ttc')
    chinese = font_path.exists()
    fp = FontProperties(fname=str(font_path)) if chinese else FontProperties()
    fig,ax = plt.subplots(figsize=(16,8),layout='constrained')
    ax.set(xlim=(0,16),ylim=(0,8)); ax.axis('off')
    def txt(x,y,s,size=12,**kw):
        ax.text(x,y,s,fontproperties=fp,fontsize=size,ha='center',va='center',**kw)
    def arrow(a,b,y,color='#db5545'):
        ax.add_patch(FancyArrowPatch((a,y),(b,y),arrowstyle='-|>',mutation_scale=15,lw=2,color=color))
    def box(x,y,w,h,label,color='#e4edfa'):
        ax.add_patch(Rectangle((x-w/2,y-h/2),w,h,facecolor=color,edgecolor='#536b89',lw=1.5))
        txt(x,y,label)
    title = '本次 MNIST 全息记录与 D2NN 重建光路（仿真）' if chinese else 'MNIST inline holography and D2NN reconstruction (simulation)'
    txt(8,7.6,title,21)
    txt(8,7.02,f'wavelength = {cfg.wavelength*1e9:g} nm | phase plates = {cfg.layers} | distance labels are physical; drawing not to scale',11)
    txt(1.8,6.45,'① 全息记录' if chinese else '1. Recording',15)
    box(1.6,5.5,2.3,.9,'激光器：扩束、准直\n输出平面波' if chinese else 'Laser + collimator\nPlane wave')
    box(5,5.5,1.3,1.3,'物体' if chinese else 'Object')
    box(10,5.5,1.6,1.3,'记录相机' if chinese else 'Camera')
    arrow(2.8,4.3,5.5); arrow(5.7,9.1,5.5)
    txt(7.4,5.9,f'z_record = {cfg.record_distance*1e3:g} mm')
    obj_um = cfg.object_samples*cfg.phase_pitch/cfg.samples_per_pixel*1e6
    side_um = cfg.phase_pixels*cfg.phase_pitch*1e6
    txt(5,4.45,f'{obj_um:g} x {obj_um:g} um\nt = 1 - {cfg.object_contrast:g} x MNIST',11)
    txt(10,4.45,f'H = |reference + scattered field|^2\nrecorded area: {side_um:g} x {side_um:g} um',11)
    txt(13.4,5.5,'透明背景提供参考光\n数据归一化后加载' if chinese else 'Transparent background reference\nNormalize H and load',12)
    txt(2.0,3.68,'② D2NN 重建' if chinese else '2. Reconstruction',15)
    box(1.0,2.6,1.7,.85,'激光器 + 准直\n平面波' if chinese else 'Laser + collimator\nPlane wave')
    box(3.0,2.6,.9,1.2,'H')
    arrow(1.9,2.5,2.6)
    positions=np.linspace(4.7,12.3,cfg.layers)
    last=3.5
    for i,x in enumerate(positions):
        arrow(last,x-.17,2.6)
        box(x,2.6,.28,1.35,'','#d7c2ed')
        txt(x,1.63,f'P{i+1}\nz={(i+1)*cfg.segment_distance*1e3:g} mm',10)
        last=x+.17
    arrow(last,14.2,2.6)
    box(14.7,2.6,.8,1.4,'像' if chinese else 'Image')
    txt(14.5,1.63,f'z={(cfg.layers+1)*cfg.segment_distance*1e3:g} mm\nROI {obj_um:g} um',10)
    txt(3,1.6,'振幅加载器\nz = 0' if chinese else 'Amplitude loader\nz = 0',10)
    txt(9,3.53,f'Every gap = {cfg.segment_distance*1e3:g} mm; plate side = {side_um:g} um',12)
    txt(8,.8,f'Each plate: {cfg.phase_pixels} x {cfg.phase_pixels} phase cells; pitch {cfg.phase_pitch*1e6:g} um; '
        f'{cfg.samples_per_pixel} x {cfg.samples_per_pixel} samples/cell',12)
    txt(8,.28,'全息图加载器与相位板是不同器件；输出为亮数字对比度图，并非物体透射光强。' if chinese else
        'Hologram loader and phase plates are different devices; output is a bright digit contrast image.',11)
    fig.savefig(out/'optical_path.png',dpi=180); fig.savefig(out/'optical_path.svg'); plt.close(fig)


@torch.no_grad()
def export(model,physics,test,cfg,state,out,device):
    # Test data are accessed only after optimization has finished.
    indices = np.random.default_rng(cfg.test_seed).choice(len(test),cfg.test_samples,replace=False)
    images = test.data[torch.as_tensor(indices)].to(device)
    labels = test.targets[torch.as_tensor(indices)].tolist()
    incident,target,hologram = physics(images)
    final = model(incident)
    initial = D2NN(cfg).to(device)
    initial.phase.copy_(state['initial_phase'].to(device))
    before = initial(incident)
    terms = objective(final,target,cfg)
    before_terms = objective(before,target,cfg)
    arrays = dict(test_indices=indices,labels=labels,target_digit=target.cpu().numpy(),
                  object_amplitude=(1-cfg.object_contrast*target).cpu().numpy(),
                  hologram_intensity=hologram.cpu().numpy(),incident_field=incident.cpu().numpy(),
                  output_intensity=final.cpu().numpy(),initial_output_intensity=before.cpu().numpy(),
                  phase_rad=model.phase.cpu().numpy(),config_json=json.dumps(asdict(cfg)))
    np.savez_compressed(out/'test_arrays.npz',**arrays)
    np.savez_compressed(out/'weights.npz',phase_rad=model.phase.cpu().numpy(),config_json=json.dumps(asdict(cfg)))
    metrics=[]
    fig,axes=plt.subplots(cfg.test_samples,4,figsize=(12,3.3*cfg.test_samples),squeeze=False,layout='constrained')
    for row,(idx,label) in enumerate(zip(indices,labels)):
        roi=center(final[row],cfg.object_samples)
        roi0=center(before[row],cfg.object_samples)
        values=[target[row],hologram[row],roi0,roi]
        titles=[f'Target digit {label} (test #{idx})','Input hologram (linear)',
                'Before training','Trained D2NN']
        for ax,value,title in zip(axes[row],values,titles):
            value=value.cpu().numpy()
            ax.imshow(value/max(float(value.max()),1e-20),cmap='gray',vmin=0,vmax=1,interpolation='nearest')
            ax.set_title(title,fontsize=11); ax.axis('off')
        nmse=float(terms[1][row]); eta=float(terms[2][row])
        metrics.append(dict(test_index=int(idx),label=label,shape_nmse=nmse,
                            efficiency_before_loader=eta,initial_shape_nmse=float(before_terms[1][row])))
        axes[row,3].set_title(f'Trained D2NN\nNMSE={nmse:.4f}, efficiency={eta:.2%}',fontsize=10)
    fig.suptitle('Fixed random test draw; each panel peak-normalized for display only',fontsize=13)
    fig.savefig(out/'reconstruction.png',dpi=180); plt.close(fig)
    (out/'test_metrics.json').write_text(json.dumps(metrics,indent=2),encoding='utf-8')
    fig,axes=plt.subplots(1,cfg.layers,figsize=(3*cfg.layers,3.2),squeeze=False,layout='constrained')
    for i,ax in enumerate(axes[0]):
        im=ax.imshow(np.remainder(arrays['phase_rad'][i],2*np.pi),cmap='twilight',vmin=0,vmax=2*np.pi)
        ax.set_title(f'Phase plate {i+1}'); ax.axis('off')
    fig.colorbar(im,ax=axes.ravel().tolist(),label='rad'); fig.savefig(out/'phase_plates.png',dpi=180); plt.close(fig)
    history=np.asarray(state['history'])
    if len(history):
        fig,axes=plt.subplots(1,2,figsize=(10,4),layout='constrained')
        axes[0].plot(history[:,0],history[:,2],label='Train (online)')
        axes[0].plot(history[:,0],history[:,5],label='Validation')
        axes[0].set(xlabel='Epoch',ylabel='Shape NMSE'); axes[0].legend()
        axes[1].plot(history[:,0],100*history[:,3],label='Train (online)')
        axes[1].plot(history[:,0],100*history[:,6],label='Validation')
        axes[1].set(xlabel='Epoch',ylabel='ROI efficiency (%)'); axes[1].legend()
        fig.savefig(out/'loss.png',dpi=180); plt.close(fig)
    plot_path(cfg,out)
    print('Random test reconstruction:',json.dumps(metrics,indent=2),flush=True)


def run(cfg=None, out=None, device=DEVICE, resume=RESUME, test_only=TEST_ONLY):
    cfg = cfg or Config()
    out = Path(out or OUTPUT_DIR); out.mkdir(parents=True,exist_ok=True)
    if not (1 <= cfg.train_samples <= 60000-cfg.validation_samples and cfg.validation_samples > 0):
        raise ValueError('Training/validation samples must be positive and disjoint within 60000.')
    if not (1 <= cfg.test_samples <= 10000 and cfg.epochs > 0 and cfg.batch_size > 0):
        raise ValueError('Invalid test count / epochs / batch size.')
    torch.set_num_threads(min(8,torch.get_num_threads()))
    torch.manual_seed(cfg.seed)
    model=D2NN(cfg).to(device); physics=HologramPhysics(cfg).to(device)
    optimizer=torch.optim.Adam(model.parameters(),lr=cfg.lr)
    checkpoint=out/'latest.pt'
    state=dict(config=asdict(cfg),epoch=0,phase=model.phase.detach().cpu().clone(),
               initial_phase=model.phase.detach().cpu().clone(),history=[],elapsed_seconds=0.)
    if checkpoint.exists():
        if not resume and not test_only:
            raise FileExistsError(f'{checkpoint} already exists. Choose a new OUTPUT_DIR for a fresh run.')
        state=torch.load(checkpoint,map_location='cpu',weights_only=True)
        if state['config'] != asdict(cfg):
            raise ValueError('Settings differ from checkpoint. Restore settings or choose a new OUTPUT_DIR.')
        with torch.no_grad(): model.phase.copy_(state['phase'].to(device))
        optimizer.load_state_dict(state['optimizer'])
        print(f'Resuming completed epoch {state["epoch"]}/{cfg.epochs}',flush=True)
    elif test_only:
        raise FileNotFoundError(checkpoint)
    train,test=load_mnist()
    order=torch.randperm(len(train),generator=torch.Generator().manual_seed(cfg.seed))
    ids=order[:cfg.train_samples]
    val_ids=order[cfg.train_samples:cfg.train_samples+cfg.validation_samples]
    # Loading raw pixels to GPU is only ~40 MB. Holograms are computed per batch.
    train_images=train.data[ids].to(device)
    val_images=train.data[val_ids].to(device)
    test_ids=np.random.default_rng(cfg.test_seed).choice(len(test),cfg.test_samples,replace=False)
    np.savez(out/'split_indices.npz',train_indices=ids.numpy(),validation_indices=val_ids.numpy(),test_indices=test_ids)
    (out/'config.json').write_text(json.dumps(asdict(cfg),indent=2),encoding='utf-8')
    print(f'Device: {device} | Train {len(ids)} | Validation {len(val_ids)} | Test draw {test_ids.tolist()}',flush=True)
    print(f'Output: {out}\nOnly phase plates are trainable; labels never enter the model.',flush=True)
    sync(device); started=time.perf_counter(); prior=state['elapsed_seconds']
    if not test_only:
        for epoch in range(state['epoch']+1,cfg.epochs+1):
            sync(device); epoch_start=time.perf_counter(); last_print=epoch_start
            # Independent epoch permutations make checkpoint recovery reproducible.
            permutation=torch.randperm(len(ids),generator=torch.Generator().manual_seed(cfg.seed+epoch)).to(device)
            total=torch.zeros(3,device=device); seen=0
            lr=cfg.lr*(.1+.9*.5*(1+math.cos(math.pi*(epoch-1)/cfg.epochs)))
            for group in optimizer.param_groups: group['lr']=lr
            for batch_no,batch_ids in enumerate(permutation.split(cfg.batch_size),1):
                incident,target,_=physics(train_images[batch_ids])
                optimizer.zero_grad(set_to_none=True)
                terms=objective(model(incident),target,cfg)
                loss=terms[0].mean()
                if not torch.isfinite(loss): raise FloatingPointError('Non-finite training loss')
                loss.backward(); optimizer.step()
                total += torch.stack([v.detach().sum() for v in terms]); seen+=len(batch_ids)
                if batch_no % cfg.print_batches == 0:
                    sync(device); now=time.perf_counter()
                    print(f'Epoch {epoch}/{cfg.epochs} | {seen}/{len(ids)} images | '
                          f'loss {float(total[0]/seen):.5f} | interval {now-last_print:.1f}s',flush=True)
                    last_print=now
            validation=evaluate(model,physics,val_images,cfg,device)
            training=(total/seen).cpu().tolist()
            sync(device); now=time.perf_counter(); elapsed=prior+now-started
            row=[epoch,*training,*validation,now-epoch_start,elapsed]
            state['history'].append(row)
            state.update(epoch=epoch,phase=model.phase.detach().cpu().clone(),
                         optimizer=optimizer.state_dict(),elapsed_seconds=elapsed)
            atomic_checkpoint(checkpoint,state); write_history(out,state['history'])
            print(f'Epoch {epoch}/{cfg.epochs} DONE | train NMSE {training[1]:.5f} | '
                  f'val NMSE {validation[1]:.5f} | val efficiency {validation[2]:.2%} | '
                  f'epoch {row[-2]:.1f}s | total {elapsed/60:.1f}min | '
                  f'est. remaining {(cfg.epochs-epoch)*row[-2]/60:.1f}min',flush=True)
    export(model,physics,test,cfg,state,out,device)
    print(f'Finished. Results: {out}',flush=True)
    return state


if __name__ == '__main__':
    run()
