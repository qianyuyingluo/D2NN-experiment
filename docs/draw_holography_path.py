"""Draw a conceptual inline-holography / D2NN reconstruction apparatus.

Run directly. The phase colors and image thumbnails are illustrations, not
simulated reconstruction results. All distances are symbolic, not to scale.
"""
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle, Ellipse, Polygon, FancyArrowPatch
from matplotlib.font_manager import FontProperties

OUT = Path(__file__).resolve().parent / 'images' / 'holography'
FONT = FontProperties(fname='C:/Windows/Fonts/msyh.ttc')
plt.rcParams['svg.fonttype'] = 'path'
fig, ax = plt.subplots(figsize=(18, 10.5), dpi=170)
fig.patch.set_facecolor('#f5f7fb')
ax.set(xlim=(0, 18), ylim=(0, 10.5))
ax.axis('off')

def text(x, y, s, size=13, color='#203249', ha='center', **kw):
    return ax.text(x, y, s, fontproperties=FONT, fontsize=size, color=color,
                   ha=ha, va='center', **kw)

def arrow(x1, y1, x2, y2, color='#df4d43', dashed=False, **kw):
    ax.add_patch(FancyArrowPatch((x1,y1),(x2,y2), arrowstyle='-|>',
                 mutation_scale=15, lw=1.8, color=color,
                 linestyle='--' if dashed else '-', **kw))

def beam(x1, x2, y, half=.34):
    ax.add_patch(Rectangle((x1,y-half), x2-x1, 2*half,
                          color='#ff7867', alpha=.11, lw=0))
    for dy in [-half,0,half]:
        ax.plot([x1,x2],[y+dy,y+dy],color='#e9695d',alpha=.65,lw=1)
    arrow(x1, y, x2, y)

def laser(x,y):
    ax.add_patch(Rectangle((x-.6,y-.34),1.2,.68,facecolor='#344963',edgecolor='none'))
    text(x,y,'激光器',12,'white')

def lens(x,y):
    ax.add_patch(Ellipse((x,y),.30,1.05,facecolor='#d6edff',edgecolor='#5693bd',lw=1.5))
    text(x,y-.95,'扩束 / 准直',12)

def panel(x,y,w=1.0,h=1.45):
    ax.add_patch(Rectangle((x-w/2,y-h/2),w,h,facecolor='white',edgecolor='#546b85',lw=2,zorder=4))

def hologram(x,y):
    panel(x,y)
    q=np.linspace(-1,1,120)
    xx,yy=np.meshgrid(q,q)
    h=.5+.22*np.cos(32*((xx-.25)**2+(yy-.25)**2))+.20*np.cos(29*((xx+.15)**2+(yy+.30)**2))
    ax.imshow(h,cmap='gray',vmin=0,vmax=1,extent=(x-.46,x+.46,y-.67,y+.67),zorder=5)

def phase(x,y,label):
    ax.add_patch(Polygon([(x-.15,y-.65),(x+.15,y-.48),(x+.15,y+.65),(x-.15,y+.48)],
                        facecolor='#d5c1ee',edgecolor='#79609d',lw=1.6,zorder=5))
    for off in [-.3,-.1,.1,.3]:
        ax.plot([x-.12,x+.12],[y+off,y+off+.13],color='#8866ae',lw=1,zorder=6)
    text(x,y-.98,label,12)

def distance(x1,x2,y,label):
    ax.annotate('',(x2,y),(x1,y),arrowprops=dict(arrowstyle='<->',color='#6d7c90',lw=1))
    text((x1+x2)/2,y+.24,label,11,color='#6d7c90')

text(.65,9.96,'D2NN 全息图像重建：两段光路',25,ha='left',weight='bold')
text(.65,9.45,'先记录干涉条纹，再把条纹加载成光场，由训练好的相位板重建图像。',14,ha='left',color='#65758b')

for y in [5.7,1.0]:
    ax.add_patch(Rectangle((.45,y),17.1,3.45,facecolor='white',edgecolor='#dce3ed',lw=1,zorder=-5))

text(.85,8.76,'① 记录：物体 → 全息图',18,ha='left')
y=7.25
laser(1.65,y)
beam(2.25,5.5,y)
lens(3.25,y)
panel(6,y)
text(6,y,'3',45,'#23384f',zorder=6)
text(6,6.25,'透明背景上的物体',12)
beam(6.55,11.2,y,.38)
for start in [y-.24,y+.24]:
    for end in [y-.58,y+.58]:
        ax.plot([6.55,11.2],[start,end],color='#b180b8',alpha=.7,lw=1)
text(8.85,8.04,'未散射参考光 + 物体散射光',12)
distance(6.6,11.1,5.97,r'$z_0$：物体到记录面')
panel(11.65,y,.7,1.65)
text(11.65,y,'相\n机',14,zorder=6)
arrow(12.12,y,13.15,y,color='#4d85b8',dashed=True)
hologram(13.85,y)
text(13.85,6.22,'记录的全息图 H',12)
text(15.85,7.40,'同轴记录\n无需独立参考臂',13)
text(15.85,6.55,r'$H=|R+O|^2$',17)

# A blue dashed path represents image data, not a propagating optical beam.
ax.plot([13.85,13.85,5.4],[6.04,4.93,4.93],color='#4d85b8',ls='--',lw=1.8)
arrow(5.4,4.93,5.4,3.62,color='#4d85b8',dashed=True)
text(9.6,5.18,'数据传递 / 加载（不是光直接穿过相机）',12,color='#3c79ab')

text(.85,4.04,'② D2NN 重建光路',18,ha='left')
y=2.8
laser(1.65,y)
beam(2.25,4.86,y)
lens(3.25,y)
hologram(5.4,y)
text(5.4,1.72,'全息图加载器',12)
text(5.4,1.35,'振幅 SLM / 透射片',10,color='#65758b')
for a,b in [(5.94,7.75),(8.05,9.75),(10.05,11.75),(12.05,14.8)]:
    beam(a,b,y,.36)
    ax.plot([a,b],[y-.32,y+.32],color='#be7eae',alpha=.6,lw=.9)
    ax.plot([a,b],[y+.32,y-.32],color='#be7eae',alpha=.6,lw=.9)
for x,label in [(7.9,'相位板 1'),(9.9,'相位板 2'),(11.9,'相位板 N')]:
    phase(x,y,label)
text(10.9,3.38,'…',20)
distance(6.0,7.65,3.49,r'$d_0$')
distance(8.16,9.65,3.49,r'$d_1$')
distance(12.15,14.7,3.49,r'$d_N$')
panel(15.35,y,1.0,1.5)
ax.add_patch(Rectangle((14.89,y-.71),.92,1.42,facecolor='#142035',edgecolor='none',zorder=5))
text(15.35,y,'3',45,'#ffeac2',zorder=6)
text(15.35,1.72,'输出面：相机 / 光屏',12)
text(15.35,1.35,r'$I_{out}=|U_{out}|^2$',13)

text(.7,.58,'红色实线：光传播    蓝色虚线：图像数据    紫色板：训练后固定的相位调制',12,ha='left')
text(.7,.17,'概念示意，未按比例；条纹和数字为示意图，不是仿真结果。层数、距离与加载方式须在训练时确定。',11,ha='left',color='#65758b')
OUT.mkdir(parents=True,exist_ok=True)
for suffix in ['png','svg']:
    path=OUT/f'holography_optical_path.{suffix}'
    fig.savefig(path,bbox_inches='tight',pad_inches=.14,facecolor=fig.get_facecolor())
    print(path)
plt.close(fig)
