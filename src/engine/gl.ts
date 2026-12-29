export class Program {
  readonly p: WebGLProgram;
  private gl: WebGL2RenderingContext;
  private loc = new Map<string, WebGLUniformLocation | null>();

  constructor(gl: WebGL2RenderingContext, vs: string, fs: string) {
    this.gl = gl;
    const v = this.compile(gl.VERTEX_SHADER, vs);
    const f = this.compile(gl.FRAGMENT_SHADER, fs);
    const p = gl.createProgram()!;
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    gl.deleteShader(v);
    gl.deleteShader(f);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p) || "Unknown link error";
      gl.deleteProgram(p);
      throw new Error(`Shader link failed: ${log}`);
    }
    this.p = p;
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s) || "Unknown compile error";
      gl.deleteShader(s);
      throw new Error(`Shader compile failed:\n${log}`);
    }
    return s;
  }

  private u(name: string): WebGLUniformLocation | null {
    if (!this.loc.has(name)) {
      this.loc.set(name, this.gl.getUniformLocation(this.p, name));
    }
    return this.loc.get(name)!;
  }

  use() {
    this.gl.useProgram(this.p);
    return this;
  }

  f(name: string, x: number) {
    this.gl.uniform1f(this.u(name), x);
    return this;
  }

  f2(name: string, x: number, y: number) {
    this.gl.uniform2f(this.u(name), x, y);
    return this;
  }

  f3(name: string, v: readonly number[] | Float32Array) {
    this.gl.uniform3f(this.u(name), v[0], v[1], v[2]);
    return this;
  }

  f4(name: string, x: number, y: number, z: number, w: number) {
    this.gl.uniform4f(this.u(name), x, y, z, w);
    return this;
  }

  i(name: string, x: number) {
    this.gl.uniform1i(this.u(name), x);
    return this;
  }

  i2(name: string, x: number, y: number) {
    this.gl.uniform2i(this.u(name), x, y);
    return this;
  }

  fv(name: string, v: Float32Array | number[]) {
    this.gl.uniform1fv(this.u(name), v);
    return this;
  }

  v3v(name: string, v: Float32Array) {
    this.gl.uniform3fv(this.u(name), v);
    return this;
  }

  v4v(name: string, v: Float32Array) {
    this.gl.uniform4fv(this.u(name), v);
    return this;
  }

  m4(name: string, m: Float32Array) {
    this.gl.uniformMatrix4fv(this.u(name), false, m);
    return this;
  }

  tex(name: string, unit: number, texture: WebGLTexture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.u(name), unit);
    return this;
  }

  tex3D(name: string, unit: number, texture: WebGLTexture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_3D, texture);
    gl.uniform1i(this.u(name), unit);
    return this;
  }
}

export interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  cocTex?: WebGLTexture;
  w: number;
  h: number;
}

export function createTarget(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  opts: { mipmap?: boolean; withCoc?: boolean; useFloat?: boolean } = {},
): Target {
  const { mipmap = false, withCoc = false, useFloat = true } = opts;

  const mkTex = (internalFormat: number, format: number, type: number, mip: boolean) => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  };

  const tex = useFloat
    ? mkTex(gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, mipmap)
    : mkTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, mipmap);

  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

  let cocTex: WebGLTexture | undefined;
  if (withCoc) {
    // RG16F: R = weighted coc accumulator (coc * weight), G = weight accumulator
    cocTex = useFloat
      ? mkTex(gl.RG16F, gl.RG, gl.HALF_FLOAT, false)
      : mkTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, false);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, cocTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  } else {
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, cocTex, w, h };
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target) {
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
  if (t.cocTex) gl.deleteTexture(t.cocTex);
}
