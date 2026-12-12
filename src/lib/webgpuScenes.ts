// =================================================================
// Loom — WebGPU scene renderer (3D / particles / live globe)
// =================================================================
// Sibling to LoomRenderer (2D scatter). Handles scatter3d + firefly
// via scenes.wgsl, and live `globe` via globe.wgsl. Terrain, weave,
// trail ribbons, and capture always use Canvas.
// =================================================================

import scenesWgslRaw from "@/shaders/scenes.wgsl";
import globeWgslRaw from "@/shaders/globe.wgsl";
import { packGpuPalette } from "./gpuPalette";
import type { SharedGpuDeviceLease } from "./gpuDevice";
import type { GpuSceneKind, GpuScenePoint } from "./gpuScenes";
export { isWebGpuDrawableScene } from "./gpuScenes";

const scenesWgsl: string =
  typeof scenesWgslRaw === "string"
    ? scenesWgslRaw
    : (scenesWgslRaw as unknown as { default: string }).default ?? String(scenesWgslRaw);

const globeWgsl: string =
  typeof globeWgslRaw === "string"
    ? globeWgslRaw
    : (globeWgslRaw as unknown as { default: string }).default ?? String(globeWgslRaw);

export type SceneMode = GpuSceneKind | "globe";

export interface SceneConfig {
  pointSize: number;
  opacity: number;
  glowDensity?: number;
  sizeScale?: number;
  palette?: string[];
  clearColor?: [number, number, number];
  yaw?: number;
  pitch?: number;
  zoom?: number;
  mode?: SceneMode;
  time?: number;
  /** Flat plot rect in CSS px (firefly) — matches the Canvas axes overlay. */
  plotRect?: { left: number; top: number; right: number; bottom: number };
  /** CSS-pixel camera frame shared with the orbit axes and hit targets. */
  orbitFrame?: { cx: number; cy: number; scale: number };
}

const MODE_INDEX: Record<string, number> = {
  scatter3d: 0,
  firefly: 1,
  trailRibbon: 2,
  globe: 3,
};

const DEFAULT_PALETTE = [
  [0.424, 0.361, 0.906], [0, 0.839, 0.561], [1, 0.42, 0.42], [1, 0.851, 0.239],
  [0, 0.706, 0.847], [0.906, 0.486, 0.361], [0.635, 0.608, 0.996], [0.455, 0.725, 1],
];

export class LoomSceneRenderer {
  deviceLost = false;
  private initGeneration = 0;
  private disposed = false;
  private deviceLease: SharedGpuDeviceLease | null = null;
  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private computePipeline: GPUComputePipeline | null = null;
  private renderPipeline: GPURenderPipeline | null = null;
  private uniformBuffer: GPUBuffer | null = null;
  private dataBuffer: GPUBuffer | null = null;
  private screenBuffer: GPUBuffer | null = null;
  private dataCapacityBytes = 0;
  private screenCapacityBytes = 0;
  private computeBindGroup: GPUBindGroup | null = null;
  private renderBindGroup: GPUBindGroup | null = null;
  private paletteBuffer: GPUBuffer | null = null;
  private pointCount = 0;
  private config: SceneConfig = {
    pointSize: 5,
    opacity: 0.75,
    sizeScale: 1,
    yaw: 0.55,
    pitch: 0.35,
    zoom: 1,
    mode: "scatter3d",
    time: 0,
  };
  private bounds = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };

  async init(
    canvas: HTMLCanvasElement,
    deviceLease: SharedGpuDeviceLease,
    onDeviceLost?: () => void,
  ): Promise<boolean> {
    const gen = ++this.initGeneration;
    this.disposed = false;
    this.deviceLost = false;
    try {
      if (!navigator.gpu) return false;
      if (gen !== this.initGeneration || this.disposed) return false;
      this.deviceLease = deviceLease;
      this.device = deviceLease.device;
      void deviceLease.device.lost.then(() => {
        if (gen !== this.initGeneration) return;
        this.deviceLost = true;
        this.device = null;
        this.context = null;
        onDeviceLost?.();
      });
      this.context = canvas.getContext("webgpu") as GPUCanvasContext;
      if (!this.context) return false;
      const format = navigator.gpu.getPreferredCanvasFormat();
      this.context.configure({ device: this.device, format, alphaMode: "premultiplied" });
      await this.createPipelines(format);
      if (gen !== this.initGeneration || this.disposed) return false;
      return true;
    } catch (e) {
      console.warn("WebGPU scene init failed:", e);
      return false;
    }
  }

  private async createPipelines(format: GPUTextureFormat) {
    if (!this.device) return;
    this.ensurePipelinesForMode(this.config.mode ?? "scatter3d", format);
    this.uniformBuffer = this.device.createBuffer({
      size: 96,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.paletteBuffer = this.device.createBuffer({
      size: 32 * 3 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  private ensurePipelinesForMode(mode: SceneMode, format: GPUTextureFormat) {
    if (!this.device) return;
    const code = mode === "globe" ? globeWgsl : scenesWgsl;
    const shaderModule = this.device.createShaderModule({ code });
    this.computePipeline = this.device.createComputePipeline({
      layout: "auto",
      compute: { module: shaderModule, entryPoint: "compute_positions" },
    });
    this.buildRenderPipeline(format, shaderModule);
  }

  private buildRenderPipeline(format: GPUTextureFormat, shaderModule?: GPUShaderModule) {
    if (!this.device) return;
    const mode = this.config.mode ?? "scatter3d";
    const wgsl =
      shaderModule ??
      this.device.createShaderModule({ code: mode === "globe" ? globeWgsl : scenesWgsl });
    const additive = mode === "globe";
    const blend = additive
      ? {
          color: { srcFactor: "src-alpha" as const, dstFactor: "one" as const, operation: "add" as const },
          alpha: { srcFactor: "one" as const, dstFactor: "one" as const, operation: "add" as const },
        }
      : {
          color: { srcFactor: "src-alpha" as const, dstFactor: "one-minus-src-alpha" as const, operation: "add" as const },
          alpha: { srcFactor: "one" as const, dstFactor: "one-minus-src-alpha" as const, operation: "add" as const },
        };
    this.renderPipeline = this.device.createRenderPipeline({
      layout: "auto",
      vertex: { module: wgsl, entryPoint: "vertex_main" },
      fragment: {
        module: wgsl,
        entryPoint: "fragment_main",
        targets: [{ format, blend }],
      },
      primitive: { topology: "triangle-list" },
    });
  }

  uploadData(
    points: GpuScenePoint[],
    bounds: { xMin: number; xMax: number; yMin: number; yMax: number; zMin: number; zMax: number },
    config?: Partial<SceneConfig>,
  ) {
    if (!this.device || !this.uniformBuffer || !this.paletteBuffer) return;
    const prevMode = this.config.mode;
    if (config) this.config = { ...this.config, ...config };
    this.bounds = bounds;

    if (prevMode !== this.config.mode) {
      const format = navigator.gpu.getPreferredCanvasFormat();
      this.ensurePipelinesForMode(this.config.mode ?? "scatter3d", format);
    }
    if (!this.computePipeline || !this.renderPipeline) return;

    const packed = packGpuPalette(this.config.palette, DEFAULT_PALETTE as [number, number, number][]);
    this.device.queue.writeBuffer(this.paletteBuffer, 0, packed.floats as Float32Array<ArrayBuffer>);

    this.pointCount = points.length;
    if (this.pointCount === 0) return;

    const dataArray = new Float32Array(this.pointCount * 8);
    const view = new DataView(dataArray.buffer);
    for (let i = 0; i < this.pointCount; i++) {
      const p = points[i]!;
      const o = i * 8;
      dataArray[o] = p.x;
      dataArray[o + 1] = p.y;
      dataArray[o + 2] = p.z;
      view.setUint32((o + 3) * 4, p.category, true);
      dataArray[o + 4] = p.size;
      view.setUint32((o + 5) * 4, p.trail >>> 0, true);
      dataArray[o + 6] = p.t;
      dataArray[o + 7] = 0;
    }

    const needDataBytes = Math.max(32, dataArray.byteLength);
    const needScreenBytes = Math.max(32, this.pointCount * 32);
    const needRealloc =
      !this.dataBuffer ||
      !this.screenBuffer ||
      needDataBytes > this.dataCapacityBytes ||
      needScreenBytes > this.screenCapacityBytes;

    if (needRealloc) {
      this.dataBuffer?.destroy();
      this.screenBuffer?.destroy();
      const allocData = Math.max(needDataBytes, Math.ceil(needDataBytes * 1.25 / 32) * 32);
      const allocScreen = Math.max(needScreenBytes, Math.ceil(needScreenBytes * 1.25 / 32) * 32);
      this.dataBuffer = this.device.createBuffer({
        size: allocData,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      this.screenBuffer = this.device.createBuffer({
        size: allocScreen,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      this.dataCapacityBytes = allocData;
      this.screenCapacityBytes = allocScreen;
      this.computeBindGroup = null;
      this.renderBindGroup = null;
    }

    this.device.queue.writeBuffer(this.dataBuffer!, 0, dataArray);

    if (!this.computeBindGroup || !this.renderBindGroup) {
      this.computeBindGroup = this.device.createBindGroup({
        layout: this.computePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer } },
          { binding: 1, resource: { buffer: this.dataBuffer! } },
          { binding: 2, resource: { buffer: this.screenBuffer! } },
          { binding: 3, resource: { buffer: this.paletteBuffer } },
        ],
      });

      this.renderBindGroup = this.device.createBindGroup({
        layout: this.renderPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer } },
          { binding: 1, resource: { buffer: this.screenBuffer! } },
        ],
      });
    }
  }

  setCamera(yaw: number, pitch: number, zoom?: number) {
    this.config.yaw = yaw;
    this.config.pitch = pitch;
    if (zoom != null) this.config.zoom = zoom;
  }

  setTime(t: number) {
    this.config.time = t;
  }

  render(width: number, height: number) {
    if (this.device && this.context && this.pointCount === 0) {
      const encoder = this.device.createCommandEncoder();
      const clear = this.config.clearColor ?? [0.04, 0.04, 0.05];
      const pass = encoder.beginRenderPass({ colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: clear[0], g: clear[1], b: clear[2], a: 1 }, loadOp: "clear", storeOp: "store",
      }] });
      pass.end();
      this.device.queue.submit([encoder.finish()]);
      return;
    }
    if (
      !this.device ||
      !this.context ||
      !this.computePipeline ||
      !this.renderPipeline ||
      !this.uniformBuffer ||
      !this.computeBindGroup ||
      !this.renderBindGroup ||
      this.pointCount === 0
    ) {
      return;
    }

    const u = new Float32Array(24);
    u[0] = width;
    u[1] = height;
    u[2] = this.bounds.xMin;
    u[3] = this.bounds.xMax;
    u[4] = this.bounds.yMin;
    u[5] = this.bounds.yMax;
    u[6] = this.bounds.zMin;
    u[7] = this.bounds.zMax;
    u[8] = this.config.pointSize;
    u[9] = this.config.opacity;
    u[10] = this.config.sizeScale ?? 1;
    u[11] = this.config.yaw ?? 0.55;
    u[12] = this.config.pitch ?? 0.35;
    u[13] = this.config.zoom ?? 1;
    u[14] = MODE_INDEX[this.config.mode ?? "scatter3d"] ?? 0;
    u[15] = this.config.time ?? 0;
    const rect = this.config.plotRect ?? { left: 0, top: 0, right: width, bottom: height };
    u[16] = rect.left;
    u[17] = rect.top;
    u[18] = rect.right;
    u[19] = rect.bottom;
    u[20] = this.config.glowDensity ?? 1;
    const orbit = this.config.orbitFrame ?? { cx: width / 2, cy: height / 2, scale: Math.min(width, height) / 4.2 * (this.config.zoom ?? 1) };
    u[21] = orbit.cx;
    u[22] = orbit.cy;
    u[23] = orbit.scale;
    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);

    const encoder = this.device.createCommandEncoder();
    const computePass = encoder.beginComputePass();
    computePass.setPipeline(this.computePipeline);
    computePass.setBindGroup(0, this.computeBindGroup);
    computePass.dispatchWorkgroups(Math.ceil(this.pointCount / 256));
    computePass.end();

    const clear = this.config.clearColor ?? [0.04, 0.04, 0.05];
    const textureView = this.context.getCurrentTexture().createView();
    const renderPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: textureView,
          clearValue: { r: clear[0], g: clear[1], b: clear[2], a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    renderPass.setPipeline(this.renderPipeline);
    renderPass.setBindGroup(0, this.renderBindGroup);
    renderPass.draw(6, this.pointCount);
    renderPass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  destroy() {
    this.disposed = true;
    this.initGeneration++;
    this.dataBuffer?.destroy();
    this.screenBuffer?.destroy();
    this.uniformBuffer?.destroy();
    this.paletteBuffer?.destroy();
    this.dataBuffer = null;
    this.screenBuffer = null;
    this.dataCapacityBytes = 0;
    this.screenCapacityBytes = 0;
    this.computeBindGroup = null;
    this.renderBindGroup = null;
    this.deviceLease?.release();
    this.deviceLease = null;
    this.device = null;
    this.context = null;
  }
}
