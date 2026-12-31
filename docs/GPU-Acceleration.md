# GPU Acceleration (ARM64 Linux)

## Background

On ARM64 Linux boards with Mali GPUs, Agregore historically enabled a set of
Chromium command-line switches (`use-vulkan`, `ignore-gpu-blacklist`,
`enable-zero-copy`, etc.) for every device, originally tuned for the
PinePhone's Mali GPU.

These flags are not universally safe. On boards whose Vulkan stack does not
work — for example Mali **CSF-generation** GPUs (Mali-G610 and newer) driven
by the `panthor` kernel driver, where the userspace `panfrost` Vulkan driver
has no support — forcing the ANGLE Vulkan backend makes Chromium fail to
create an OpenGL ES context and the GPU process exits during initialization:

```
EGL Driver message (Error) eglCreateContext: Requested version is not supported
eglCreateContext ES 3.0 failed with error EGL_BAD_ATTRIBUTE
Exiting GPU process due to errors during initialization
```

The browser still runs (Chromium falls back to software rendering), but
hardware-accelerated GL/compositing is silently lost.

Note that plain ES 3.x via Mesa EGL often works fine on these boards; it is
specifically the forced-Vulkan flag combination that breaks.

## The `gpuWorkarounds` config option

Controls whether the ARM64 Mali workaround switches are applied. Set it in
your `~/.agregorerc`:

```json
{
  "gpuWorkarounds": "auto"
}
```

| Value | Behavior |
| --- | --- |
| `"auto"` (default) | Enable the workarounds only when the device tree identifies a Pine64 board (`/sys/firmware/devicetree/base/model` starts with `Pine64`) |
| `true` | Always enable on ARM64 Linux |
| `false` | Never enable |

## Checking what you're actually getting

- Visit `chrome://gpu` in the browser to see which backends Chromium is
  using. WebGL running through `ANGLE (Mesa, ...)` means hardware; through
  `SwiftShader` means software fallback.
- The GPU-related Chromium errors described above appear in the terminal when
  you launch the browser.

## Diagnosing the logs

- `MESA: warning: failed to connect to vdrm backend` — Mesa probing a
  virtualization backend that doesn't exist on bare metal. Harmless noise.
- `vaInitialize failed: unknown libva error` — no VAAPI driver installed for
  the board's GPU (e.g. Rockchip/Mali). Video decode then falls back to other
  paths (such as V4L2). Harmless if videos play fine.
- `eglCreateContext ... EGL_BAD_ATTRIBUTE` + `Exiting GPU process` — the
  forced-Vulkan flags are incompatible with this board's GPU. Set
  `gpuWorkarounds` to `false`.