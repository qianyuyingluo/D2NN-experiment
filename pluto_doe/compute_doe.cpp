// PLUTO 3.0 Compute DOE independent implementation, C++17 / Windows.
// Build: g++ -O3 -std=c++17 -municode -static compute_doe.cpp -o compute_doe.exe -lgdiplus -lcomdlg32
#define NOMINMAX
#include <windows.h>
#include <commdlg.h>
#include <gdiplus.h>
#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
namespace fs = std::filesystem;
using C = std::complex<double>;
using Field = std::vector<C>;
using Bytes = std::vector<unsigned char>;
constexpr double pi=3.14159265358979323846, tau=2*pi;
constexpr int W=1920, H=1080;
struct Gray { int w,h; Bytes data; };

struct Imaging {
    ULONG_PTR token{};
    Imaging() {
        Gdiplus::GdiplusStartupInput in;
        if(Gdiplus::GdiplusStartup(&token,&in,nullptr)!=Gdiplus::Ok)
            throw std::runtime_error("GDI+ startup failed");
    }
    ~Imaging(){ Gdiplus::GdiplusShutdown(token); }
};
Gray read_target(const fs::path &p) {
    Gdiplus::Bitmap bmp(p.c_str());
    int w=bmp.GetWidth(),h=bmp.GetHeight();
    if(w<1 || h<1 || w>400 || h>400) throw std::runtime_error("Use a readable image with width and height <= 400.");
    Gray g{w,h,Bytes(w*h)};
    for(int y=0;y<h;y++) for(int x=0;x<w;x++){
        Gdiplus::Color c;
        if(bmp.GetPixel(x,y,&c)!=Gdiplus::Ok) throw std::runtime_error("Image decode failed.");
        g.data[y*w+x]=(11*c.GetR()+16*c.GetG()+5*c.GetB())/32;
    }
    if(*std::max_element(g.data.begin(),g.data.end())==0) throw std::runtime_error("Empty black target.");
    return g;
}
void save_png(const fs::path &p,int w,int h,const Bytes &a){
    // 8-bit identity palette, exactly one phase code per pixel.
    const CLSID png={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    Gdiplus::Bitmap bmp(w,h,PixelFormat8bppIndexed);
    std::vector<UINT> storage(258);
    auto pal=reinterpret_cast<Gdiplus::ColorPalette*>(storage.data());
    pal->Flags=Gdiplus::PaletteFlagsGrayScale; pal->Count=256;
    for(unsigned i=0;i<256;i++) pal->Entries[i]=0xff000000u+i*0x10101u;
    if(bmp.SetPalette(pal)!=Gdiplus::Ok) throw std::runtime_error("Palette error.");
    Gdiplus::Rect r(0,0,w,h); Gdiplus::BitmapData bits{};
    if(bmp.LockBits(&r,Gdiplus::ImageLockModeWrite,PixelFormat8bppIndexed,&bits)!=Gdiplus::Ok)
        throw std::runtime_error("PNG buffer error.");
    for(int y=0;y<h;y++) std::copy_n(a.data()+y*w,w,static_cast<BYTE*>(bits.Scan0)+y*bits.Stride);
    bmp.UnlockBits(&bits);
    if(bmp.Save(p.c_str(),&png,nullptr)!=Gdiplus::Ok) throw std::runtime_error("PNG write failed.");
}

// Mixed radix Cooley-Tukey for default powers of two and the optional period 200.
struct FFT {
    int n;
    Field roots,work;
    explicit FFT(int size):n(size),roots(n),work(n) {
        for(int k=0;k<n;++k) roots[k]=std::polar(1.,-tau*k/n);
    }
    void transform(const C *src,C *dst,int stride,int m) {
        if(m==1){*dst=*src; return;}
        int radix=(m%2==0)?2:5, part=m/radix;
        for(int j=0;j<radix;++j) transform(src+j*stride,dst+j*part,stride*radix,part);
        if(radix==2){
            for(int k=0;k<part;++k){
                C a=dst[k], b=dst[k+part]*roots[k*stride];
                dst[k]=a+b; dst[k+part]=a-b;
            }
        } else {
            for(int k=0;k<part;++k){
                C t[5]{};
                for(int j=0;j<5;++j) for(int l=0;l<5;++l)
                    t[j]+=dst[k+l*part]*roots[((k+j*part)*l*stride)%n];
                for(int j=0;j<5;++j) dst[k+j*part]=t[j];
            }
        }
    }
    void apply(Field &a,bool inverse){
        if(inverse) for(C &v:a) v=std::conj(v);
        for(int i=0;i<n;++i){
            transform(a.data()+i*n,work.data(),1,n);
            std::copy(work.begin(),work.end(),a.begin()+i*n);
        }
        Field column(n);
        for(int i=0;i<n;++i){
            for(int j=0;j<n;++j) column[j]=a[i+j*n];
            transform(column.data(),work.data(),1,n);
            for(int j=0;j<n;++j) a[i+j*n]=inverse ? std::conj(work[j]) / double(n*n) : work[j];
        }
    }
};
struct RandWin {
    uint32_t state;
    unsigned next(){state=214013u*state+2531011u; return (state>>16)&32767u;}
};
C unit(C z){ double a=std::abs(z); return a==0?C{}:z/a; }
int shifted(int x,int n){return (x+n/2)%n;}
int index_png(int x,int y,int n){ return (n-1-shifted(y,n))*n+shifted(x,n); }

Bytes compute(const Gray &g,FFT &fft,uint32_t seed,unsigned skip,int levels){
    const int n=fft.n;
    std::vector<double> target(n*n),sinc(n);
    for(int i=0;i<n;++i){
        double x=pi*std::min(i,n-i)/n;
        sinc[i]=i==0?1:std::sin(x)/x;
    }
    double energy=0;
    // Center in the signal plane with upward y, then ifftshift and correct aperture.
    for(int y=0;y<g.h;++y) for(int x=0;x<g.w;++x){
        int i=(x-g.w/2+n)%n,j=(g.h-1-y-g.h/2+n)%n;
        double a=std::sqrt(g.data[y*g.w+x]/255.)/(sinc[i]*sinc[j]);
        target[j*n+i]=a; energy+=a*a;
    }
    RandWin rng{seed};
    for(unsigned k=0;k<skip;k++) rng.next();
    Field f(n*n);
    for(int i=0;i<n*n;++i) f[i]=std::polar(target[i],tau*rng.next()/32767.);
    fft.apply(f,false);
    for(C &z:f) z=unit(z);
    Bytes tile(n*n);
    for(int step=1;step<=30;++step){
        fft.apply(f,true);
        double gain=1;
        if(step>10){
            gain=0;
            for(int i=0;i<n*n;++i) if(target[i]>1e-4) gain+=std::abs(f[i])*target[i];
            gain/=energy;
        }
        for(int i=0;i<n*n;++i)
            if(step<=10 || target[i]>1e-4) f[i]=gain*target[i]*unit(f[i]);
        fft.apply(f,false);
        for(int i=0;i<n*n;++i){
            if(step<=20){ f[i]=unit(f[i]); continue; }
            double a=(std::arg(f[i])+pi)*levels/tau;
            int nearest=int(std::floor(a+0.4999999999));
            if(step==30) tile[index_png(i%n,i/n,n)]=(nearest%levels)*(256/levels);
            else if(std::abs(a-nearest)<0.05*(step-20)) f[i]=std::polar(1.,nearest*tau/levels-pi);
            else f[i]=unit(f[i]);
        }
    }
    return tile;
}
Bytes preview(const Bytes &tile,FFT &fft){
    int n=fft.n;
    Field f(n*n);
    for(int y=0;y<n;++y) for(int x=0;x<n;++x)
        f[y*n+x]=std::polar(1.,tau*tile[(n-1-y)*n+x]/256);
    fft.apply(f,true);
    double lo=std::norm(f[0]),hi=lo;
    for(C z:f){lo=std::min(lo,std::norm(z)); hi=std::max(hi,std::norm(z));}
    Bytes image(n*n);
    if(hi>lo) for(int i=0;i<n*n;++i)
        image[index_png(i%n,i/n,n)]=static_cast<BYTE>(std::min(255.,256*(std::norm(f[i])-lo)/(hi-lo)+.49));
    return image;
}
Bytes panel(const Bytes &tile,int n){
    Bytes out(W*H);
    for(int y=0;y<H;++y) for(int x=0;x<W;++x)
        out[y*W+x]=tile[((y-H/2+n/2+H*n)%n)*n+(x-W/2+n/2+W*n)%n];
    return out;
}
fs::path choose(){
    wchar_t file[32768]{};
    OPENFILENAMEW d{}; d.lStructSize=sizeof d; d.lpstrFile=file; d.nMaxFile=32768;
    d.lpstrFilter=L"Target images\0*.png;*.bmp;*.jpg;*.jpeg;*.gif;*.tif\0All\0*.*\0";
    d.lpstrTitle=L"选择目标强度图（宽高均不超过 400 像素）";
    d.Flags=OFN_FILEMUSTEXIST|OFN_NOCHANGEDIR;
    if(!GetOpenFileNameW(&d)) return {};
    return file;
}
unsigned number(const std::wstring &s,unsigned limit){
    size_t end=0; auto v=std::stoull(s,&end);
    if(end!=s.size() || v>limit) throw std::runtime_error("Invalid numeric parameter.");
    return static_cast<unsigned>(v);
}
int wmain(int argc,wchar_t **argv){
    bool gui=argc==1 || argc==2;
    try {
        Imaging imaging;
        uint32_t seed=42; unsigned skip=0; int n=0,levels=128;
        fs::path src,dir;
        if(argc==1){src=choose(); if(src.empty())return 0;}
        else if(std::wstring(argv[1])==L"--help"){
            std::cout<<"compute_doe target.png [--out NEW_DIR] [--seed 42] [--skip 0] [--size 200|256|512] [--levels 32|128|256]\n";
            return 0;
        } else src=argv[1];
        for(int i=2;i<argc;i+=2){
            if(i+1>=argc) throw std::runtime_error("Missing option value.");
            std::wstring key=argv[i], val=argv[i+1];
            if(key==L"--seed")seed=number(val,UINT32_MAX);
            else if(key==L"--skip")skip=number(val,100000000);
            else if(key==L"--out")dir=val;
            else if(key==L"--size")n=number(val,512);
            else if(key==L"--levels")levels=number(val,256);
            else throw std::runtime_error("Unknown option.");
        }
        Gray g=read_target(src);
        if(!n){n=1;while(5*n<6*std::max(g.w,g.h)) n*=2;}
        if(n<std::max(g.w,g.h) || (n!=200 && (n&(n-1))) || (levels!=32 && levels!=128 && levels!=256))
            throw std::runtime_error("Invalid period or levels.");
        FFT fft(n); Bytes tile=compute(g,fft,seed,skip,levels);
        if(dir.empty()){
            fs::path base=fs::absolute(src).parent_path()/(src.stem().wstring()+L"_DOE");
            dir=base; for(int id=2;fs::exists(dir);++id)dir=base.wstring()+L"_"+std::to_wstring(id);
        }
        if(!fs::create_directories(dir)) throw std::runtime_error("Output directory already exists.");
        save_png(dir/L"phase_tile.png",n,n,tile);
        save_png(dir/L"phase_1920x1080.png",W,H,panel(tile,n));
        save_png(dir/L"fourier_preview.png",n,n,preview(tile,fft));
        std::ofstream params(dir/L"parameters.txt");
        params<<"seed="<<seed<<"\nskip="<<skip<<"\nperiod="<<n<<"\nlevels="<<levels<<"\niterations=30\n";
        params.close(); if(!params)throw std::runtime_error("Cannot save parameters.");
        std::cout<<"OK period="<<n<<" levels="<<levels<<"\n";
        if(gui) MessageBoxW(nullptr,fs::absolute(dir).c_str(),L"相位和平面频谱已保存",MB_OK);
        return 0;
    } catch(const std::exception &e){
        std::cerr<<e.what()<<"\n"; if(gui)MessageBoxA(nullptr,e.what(),"Compute DOE",MB_ICONERROR);
        return 1;
    }
}
