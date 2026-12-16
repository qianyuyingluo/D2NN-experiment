// Use the DOE core's mixed-radix FFT and image orientation, without changing its DLL.
#define wmain unused_command_line
#include "../../compute_doe.cpp"
#undef wmain

// Ideal paraxial thin lens, plane wave, point-sampled SLM, 8 um pitch.
// Sample the focal plane at diffraction orders spaced by lambda*f/(n*p).
// Folding modulo n sums the FULL finite panel exactly at these frequencies.
extern "C" __declspec(dllexport) int __cdecl Focus(const BYTE* base, int n,
    int digital, double wavelengthNm, double focalMm, int levels,
    BYTE* output, BYTE* intensity) noexcept {
    // The 200 px DOE combined with P16/P32 needs a 400/800 px Fourier grid.
    if(!base || !output || !intensity || n<2 || (n!=400 && n!=800 && (n>512 || (n!=200 && (n&(n-1))))) ||
       !(wavelengthNm>=380 && wavelengthNm<=1100 && focalMm>=50 && focalMm<=5000) ||
       (levels!=32 && levels!=128 && levels!=256)) return 1;
    try {
        constexpr double pitch=0.008; // mm
        const double a=pitch*pitch/(2*wavelengthNm*1.e-6*focalMm);
        const int step=256/levels;
        C phase[256];
        for(int v=0;v<256;v++) phase[v]=std::polar(1.,tau*v/256);
        double u[W]; C chirp[W];
        for(int x=0;x<W;x++){
            const double dx=x-(W-1)*0.5;
            u[x]=a*dx*dx;
            chirp[x]=std::polar(1.,tau*u[x]);
        }
        Field grid(n*n);
        for(int y=0;y<H;y++){
            const int row=((H-1-y)%n)*n;
            const int v=y+(W-H)/2;
            for(int x=0;x<W;x++){
                const int k=y*W+x;
                int code=base[k];
                if(digital){
                    // Quantize only after adding the global quadratic phase.
                    const int delta=int(std::floor(0.5-(u[x]+u[v])*levels));
                    code=(code+delta*step)%256;
                    if(code<0)code+=256;
                }
                output[k]=BYTE(code);
                // Fresnel input chirp at z=f compensates the encoded lens, including residual error.
                // For the physical lens, upstream free propagation changes phase only at each order.
                grid[row+x%n]+=digital?phase[code]*chirp[x]*chirp[v]:phase[code];
            }
        }
        FFT fft(n);
        fft.apply(grid,true); // same display axes as the legacy IFTA preview
        double peak=0;
        for(auto z:grid)peak=std::max(peak,std::norm(z));
        if(!(peak>0))return 2;
        for(int i=0;i<n*n;i++)
            intensity[index_png(i%n,i/n,n)]=BYTE(std::min(255.,std::floor(255.*std::norm(grid[i])/peak+0.5)));
        return 0;
    }catch(...){return 3;}
}
