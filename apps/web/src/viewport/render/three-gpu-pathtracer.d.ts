/** What the library's own types leave out of the material used here. */
import type {
  BufferAttribute,
  DataTexture,
  Material,
  Matrix4,
  ShaderMaterial,
  Texture,
  Vector2,
} from "three";
import type { MeshBVH } from "three-mesh-bvh";

declare module "three-gpu-pathtracer" {
  export class PhysicalPathTracingMaterial extends ShaderMaterial {
    bvh: { updateFrom(tree: MeshBVH): void; dispose(): void };
    attributesArray: DataTexture & {
      updateFrom(
        normal: BufferAttribute,
        tangent: BufferAttribute,
        uv: BufferAttribute,
        color: BufferAttribute,
      ): void;
    };
    materialIndexAttribute: DataTexture & {
      updateFrom(attribute: BufferAttribute): void;
    };
    materials: DataTexture & {
      updateFrom(materials: Material[], textures: Texture[]): void;
    };
    envMapInfo: { updateFrom(map: DataTexture): void; dispose(): void };
    stratifiedTexture: DataTexture & {
      init(count: number, depth: number): void;
      next(): void;
    };
    environmentRotation: Matrix4;
    cameraWorldMatrix: Matrix4;
    invProjectionMatrix: Matrix4;
    resolution: Vector2;
    bounces: number;
    transmissiveBounces: number;
    filterGlossyFactor: number;
    seed: number;
    setDefine(name: string, value: number): void;
  }
}
