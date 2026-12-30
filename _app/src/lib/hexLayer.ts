// Draws the hexagons as one WebGL layer. Shapes are uploaded once per level and
// colors live in a small texture, so recoloring 48,000 hexagons while a weight
// is dragged is a single texture update.

import { cellToBoundary, cellToLatLng } from 'h3-js';
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as MapLibreMap } from 'maplibre-gl';
import type { LevelData, LevelId } from './data.ts';

const TEXTURE_WIDTH = 256;

interface Shapes {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  texture: WebGLTexture;
  height: number;
  vertices: number;
  origin: MercatorCoordinate;
}

const VERTEX = `#version 300 es
in vec2 a_position;
in float a_edge;
in float a_hexagon;
uniform mat4 u_matrix;
uniform sampler2D u_colors;
out float v_edge;
flat out vec4 v_color;
void main() {
  int i = int(a_hexagon);
  v_color = texelFetch(u_colors, ivec2(i % ${TEXTURE_WIDTH}, i / ${TEXTURE_WIDTH}), 0);
  v_edge = a_edge;
  gl_Position = u_matrix * vec4(a_position, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in float v_edge;
flat in vec4 v_color;
uniform float u_line;
uniform float u_tone;
out vec4 color;
void main() {
  float pixels = (1.0 - v_edge) / max(fwidth(v_edge), 1e-6);
  float line = u_line * (1.0 - smoothstep(0.3, 1.1, pixels));
  float alpha = v_color.a;
  color = vec4(mix(v_color.rgb, vec3(u_tone), line) * alpha, alpha);
}`;

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Shader error');
  return program;
}

export class HexLayer implements CustomLayerInterface {
  readonly id = 'hexagons';
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  private readonly dark: boolean;
  private map?: MapLibreMap;
  private gl?: WebGL2RenderingContext;
  private program?: WebGLProgram;
  private readonly shapes = new Map<LevelId, Shapes>();
  private pending?: { data: LevelData; colors: Uint8Array };
  private level?: LevelId;

  constructor(dark: boolean) {
    this.dark = dark;
  }

  /** `colors` holds red, green, blue and opacity bytes for each hexagon. */
  paint(data: LevelData, colors: Uint8Array) {
    this.pending = { data, colors };
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.gl = gl as WebGL2RenderingContext;
    this.program = compile(this.gl);
  }

  onRemove() {
    const gl = this.gl!;
    for (const s of this.shapes.values()) {
      gl.deleteVertexArray(s.vao);
      gl.deleteTexture(s.texture);
      s.buffers.forEach((b) => gl.deleteBuffer(b));
    }
    this.shapes.clear();
    gl.deleteProgram(this.program!);
    this.map = undefined;
  }

  private build(data: LevelData): Shapes {
    const gl = this.gl!;
    // Positions are stored relative to a nearby origin. Plain 32-bit world
    // coordinates would make the edges shake at street level.
    const [lat0, lng0] = cellToLatLng(data.ids[data.n >> 1]);
    const origin = MercatorCoordinate.fromLngLat([lng0, lat0]);
    const vertices: number[] = [];
    data.ids.forEach((id, i) => {
      const point = (lat: number, lng: number) => {
        const m = MercatorCoordinate.fromLngLat([lng, lat]);
        return [m.x - origin.x, m.y - origin.y];
      };
      const [lat, lng] = cellToLatLng(id);
      const center = point(lat, lng);
      const rim = cellToBoundary(id).map(([a, b]) => point(a, b));
      rim.forEach((p, k) => {
        const next = rim[(k + 1) % rim.length];
        vertices.push(...center, 0, i, ...p, 1, i, ...next, 1, i);
      });
    });
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    for (const [name, size, offset] of [['a_position', 2, 0], ['a_edge', 1, 8], ['a_hexagon', 1, 12]] as const) {
      const at = gl.getAttribLocation(this.program!, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 16, offset);
    }
    gl.bindVertexArray(null);
    return { vao, buffers: [buffer], texture: gl.createTexture()!, height: Math.ceil(data.n / TEXTURE_WIDTH), vertices: vertices.length / 4, origin };
  }

  render(_: WebGLRenderingContext | WebGL2RenderingContext, input: CustomRenderMethodInput) {
    const gl = this.gl!;
    if (this.pending) {
      const { data, colors } = this.pending;
      let s = this.shapes.get(data.id);
      if (!s) this.shapes.set(data.id, (s = this.build(data)));
      const pixels = new Uint8Array(TEXTURE_WIDTH * s.height * 4);
      pixels.set(colors);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, TEXTURE_WIDTH, s.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.level = data.id;
      this.pending = undefined;
    }
    const s = this.level && this.shapes.get(this.level);
    if (!s) return;
    // Move the origin in 64-bit math, then hand the result to the GPU
    const m = Float64Array.from(input.defaultProjectionData.mainMatrix as ArrayLike<number>);
    for (let r = 0; r < 4; r++) m[12 + r] += m[r] * s.origin.x + m[4 + r] * s.origin.y;
    const zoom = this.map!.getZoom() + (this.level === 'l8' ? 1.4 : 0);
    gl.useProgram(this.program!);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.texture);
    gl.uniform1i(gl.getUniformLocation(this.program!, 'u_colors'), 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.program!, 'u_matrix'), false, new Float32Array(m));
    // A faint edge in the hexagon's own color, shaded away from the roads: darker
    // where roads are white, lighter where they are dark
    gl.uniform1f(gl.getUniformLocation(this.program!, 'u_line'), Math.min(0.16, Math.max(0, (zoom - 10) * 0.08)));
    gl.uniform1f(gl.getUniformLocation(this.program!, 'u_tone'), this.dark ? 1 : 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(s.vao);
    gl.drawArrays(gl.TRIANGLES, 0, s.vertices);
    gl.bindVertexArray(null);
  }
}
