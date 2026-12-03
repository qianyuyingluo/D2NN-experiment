"""IDLE F5: draw six shapes and test the EXISTING MNIST-trained D2NN.

Keep beside train.py. No training, no MNIST download, no checkpoint writes.
The optical configuration is read from the checkpoint rather than new defaults.
"""
from pathlib import Path
import hashlib
import json
import time

import numpy as np
import torch
from PIL import Image, ImageDraw
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.font_manager import FontProperties

from train import Config, D2NN, HologramPhysics, center, objective, sync

ROOT = Path(__file__).resolve().parent
CHECKPOINT = ROOT / 'output' / 'latest.pt'
OUTPUT_DIR = ROOT / 'output' / 'geometric_shapes'
DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'
ANTIALIAS = 8


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def draw_shapes():
    """Predetermined shapes; no selecting examples based on reconstruction."""
    names = [('ring', '圆环'), ('square', '方框'), ('triangle', '三角形'),
             ('cross', '十字'), ('disk', '实心圆'), ('two_disks', '双圆点')]
    images = []
    scale = ANTIALIAS
    for name, _ in names:
        canvas = Image.new('L', (28*scale,28*scale), 0)
        draw = ImageDraw.Draw(canvas)
        def coords(values):
            return tuple(round(v*scale) for v in values)
        if name == 'ring':
            draw.ellipse(coords((5,5,23,23)), outline=255, width=3*scale)
        elif name == 'square':
            draw.rectangle(coords((5,5,23,23)), outline=255, width=3*scale)
        elif name == 'triangle':
            draw.line([coords(p) for p in [(14,4),(24,23),(4,23),(14,4)]],
                      fill=255,width=3*scale,joint='curve')
        elif name == 'cross':
            draw.rectangle(coords((12,4,16,24)),fill=255)
            draw.rectangle(coords((4,12,24,16)),fill=255)
        elif name == 'disk':
            draw.ellipse(coords((5,5,23,23)),fill=255)
        elif name == 'two_disks':
            draw.ellipse(coords((3,9,12,18)),fill=255)
            draw.ellipse(coords((16,9,25,18)),fill=255)
        images.append(np.array(canvas.resize((28,28),Image.Resampling.LANCZOS)))
    return names,np.stack(images)


def plot_comparison(names,target,hologram,roi,metrics,out,cfg):
    font_path=Path('C:/Windows/Fonts/msyh.ttc')
    fp=FontProperties(fname=str(font_path)) if font_path.exists() else FontProperties()
    fig,axes=plt.subplots(3,6,figsize=(16,8.8),layout='constrained')
    for i,(name,label) in enumerate(names):
        row,col=divmod(i,2)
        label=label if font_path.exists() else name
        titles=[f'{label}：目标', '输入全息图（线性）',
                f'固定 D2NN 输出\nNMSE={metrics[i]["shape_nmse"]:.3f}']
        for ax,data,title in zip(axes[row,col*3:col*3+3],
                                 [target[i],hologram[i],roi[i]],titles):
            ax.imshow(data/max(float(data.max()),1e-20),cmap='gray',vmin=0,vmax=1,
                      interpolation='nearest')
            ax.set_title(title,fontproperties=fp,fontsize=12)
            ax.axis('off')
    fig.suptitle('仅用 MNIST 训练的模型：六种几何图形直接前向重建（未微调）',
                 fontproperties=fp,fontsize=18)
    object_um=cfg.object_samples*cfg.phase_pitch/cfg.samples_per_pixel*1e6
    hologram_um=cfg.phase_pixels*cfg.phase_pitch*1e6
    fig.supxlabel(f'各图分别按峰值归一化显示；目标与输出为 {object_um:g} μm 区域，全息图为 {hologram_um:g} μm 区域。',
                  fontproperties=fp,fontsize=11)
    fig.savefig(out/'comparison.png',dpi=180)
    plt.close(fig)


@torch.inference_mode()
def main():
    if not CHECKPOINT.exists():
        raise FileNotFoundError(f'Train a model first: {CHECKPOINT}')
    source_hash=digest(CHECKPOINT)
    state=torch.load(CHECKPOINT,map_location='cpu',weights_only=True)
    cfg=Config(**state['config'])
    names,images=draw_shapes()
    model=D2NN(cfg).to(DEVICE).eval().requires_grad_(False)
    model.phase.copy_(state['phase'].to(DEVICE))
    physics=HologramPhysics(cfg).to(DEVICE).eval()
    sync(DEVICE); started=time.perf_counter()
    incident,target,hologram=physics(torch.from_numpy(images).to(DEVICE))
    output=model(incident)
    sync(DEVICE); elapsed=time.perf_counter()-started
    loss,nmse,efficiency=objective(output,target,cfg)
    roi=center(output,cfg.object_samples)
    pin=incident.abs().square().sum((-2,-1))
    pout=output.sum((-2,-1))
    if not torch.isfinite(output).all() or not torch.all(pout<=pin+1e-6):
        raise AssertionError('Nonfinite output or unexpected optical power gain.')
    if not torch.equal(model.phase.cpu(),state['phase']) or digest(CHECKPOINT)!=source_hash:
        raise AssertionError('Weights changed during inference.')
    OUTPUT_DIR.mkdir(parents=True,exist_ok=True)
    targets=target.cpu().numpy(); holograms=hologram.cpu().numpy(); rois=roi.cpu().numpy()
    metrics=[]
    for i,(name,label) in enumerate(names):
        metrics.append(dict(name=name,label=label,shape_nmse=float(nmse[i]),
                            efficiency_before_loader=float(efficiency[i]),
                            power_after_loader=float(pin[i]),total_screen_power=float(pout[i])))
        Image.fromarray(images[i]).save(OUTPUT_DIR/f'input_{name}.png')
    report=dict(checkpoint=str(CHECKPOINT),checkpoint_sha256=source_hash,
                trained_epoch=state['epoch'],trained_samples=cfg.train_samples,
                config=state['config'],device=DEVICE,inference_seconds=elapsed,
                weights_unchanged=True,retrained=False,examples=metrics)
    (OUTPUT_DIR/'metrics.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    np.savez_compressed(OUTPUT_DIR/'arrays.npz',names=np.array([n for n,_ in names]),
                        input_images=images,target=targets,hologram_intensity=holograms,
                        incident_field=incident.cpu().numpy(),output_intensity=output.cpu().numpy(),
                        output_roi=rois,config_json=json.dumps(state['config']),
                        checkpoint_sha256=source_hash)
    plot_comparison(names,targets,holograms,rois,metrics,OUTPUT_DIR,cfg)
    print(f'Loaded epoch {state["epoch"]}; {cfg.train_samples} MNIST training images; no retraining.',flush=True)
    print(f'Forward time ({DEVICE}): {elapsed:.3f}s; checkpoint SHA256 unchanged.',flush=True)
    for item in metrics:
        print(f'{item["name"]:12s} NMSE={item["shape_nmse"]:.5f} '
              f'ROI efficiency={item["efficiency_before_loader"]:.4%}',flush=True)
    print(f'Results: {OUTPUT_DIR}',flush=True)


if __name__=='__main__':
    main()
