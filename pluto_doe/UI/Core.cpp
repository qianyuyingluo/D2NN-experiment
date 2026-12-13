// Build the original C++ implementation into a DLL. No file I/O in this entry point.
#define wmain unused_command_line
#include "../compute_doe.cpp"
#undef wmain

extern "C" __declspec(dllexport) int __cdecl Generate(
    const unsigned char* input, int w, int h, int n, unsigned seed, int levels,
    unsigned char* unitOut, unsigned char* fullOut, unsigned char* previewOut) noexcept {
    if (!input || !unitOut || !fullOut || !previewOut || w<1 || h<1 || w>400 || h>400 ||
        n<std::max(w,h) || n>512 || (n!=200 && (n&(n-1))) ||
        (levels!=32 && levels!=128 && levels!=256)) return 1;
    try {
        Gray gray{w,h,Bytes(input,input+w*h)};
        if (*std::max_element(gray.data.begin(),gray.data.end())==0) return 2;
        FFT fft(n);
        auto tile=compute(gray,fft,seed,0,levels);
        auto full=panel(tile,n);
        auto view=preview(tile,fft);
        std::copy(tile.begin(),tile.end(),unitOut);
        std::copy(full.begin(),full.end(),fullOut);
        std::copy(view.begin(),view.end(),previewOut);
        return 0;
    } catch (...) { return 3; }
}
