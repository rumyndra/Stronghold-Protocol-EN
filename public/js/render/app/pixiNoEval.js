// PixiJS @pixi/unsafe-eval 7.4.2 — MIT, copyright (c) 2013-2023 Mathew Groves, Chad Engler.
// Source: https://github.com/pixijs/pixijs/blob/v7.4.2/packages/unsafe-eval/src/syncUniforms.ts
// Transpiled to ESM; explicit install below adapts upstream selfInstall to the app's lazy global PIXI.
// The full MIT notice is in THIRD-PARTY-NOTICES.md. No runtime code generation.
// cv = CachedValue
// v = value
// ud = uniformData
// uv = uniformValue
// l = location
const GLSL_TO_SINGLE_SETTERS = {
    vec3(gl, location, cv, v) {
        if (cv[0] !== v[0] || cv[1] !== v[1] || cv[2] !== v[2]) {
            cv[0] = v[0];
            cv[1] = v[1];
            cv[2] = v[2];
            gl.uniform3f(location, v[0], v[1], v[2]);
        }
    },
    int(gl, location, _cv, value) { gl.uniform1i(location, value); },
    ivec2(gl, location, _cv, value) { gl.uniform2i(location, value[0], value[1]); },
    ivec3(gl, location, _cv, value) { gl.uniform3i(location, value[0], value[1], value[2]); },
    ivec4(gl, location, _cv, value) { gl.uniform4i(location, value[0], value[1], value[2], value[3]); },
    uint(gl, location, _cv, value) { gl.uniform1ui(location, value); },
    uvec2(gl, location, _cv, value) { gl.uniform2ui(location, value[0], value[1]); },
    uvec3(gl, location, _cv, value) { gl.uniform3ui(location, value[0], value[1], value[2]); },
    uvec4(gl, location, _cv, value) { gl.uniform4ui(location, value[0], value[1], value[2], value[3]); },
    bvec2(gl, location, _cv, value) { gl.uniform2i(location, value[0], value[1]); },
    bvec3(gl, location, _cv, value) { gl.uniform3i(location, value[0], value[1], value[2]); },
    bvec4(gl, location, _cv, value) { gl.uniform4i(location, value[0], value[1], value[2], value[3]); },
    mat2(gl, location, _cv, value) { gl.uniformMatrix2fv(location, false, value); },
    mat4(gl, location, _cv, value) { gl.uniformMatrix4fv(location, false, value); },
};
const GLSL_TO_ARRAY_SETTERS = {
    float(gl, location, _cv, value) { gl.uniform1fv(location, value); },
    vec2(gl, location, _cv, value) { gl.uniform2fv(location, value); },
    vec3(gl, location, _cv, value) { gl.uniform3fv(location, value); },
    vec4(gl, location, _cv, value) { gl.uniform4fv(location, value); },
    int(gl, location, _cv, value) { gl.uniform1iv(location, value); },
    ivec2(gl, location, _cv, value) { gl.uniform2iv(location, value); },
    ivec3(gl, location, _cv, value) { gl.uniform3iv(location, value); },
    ivec4(gl, location, _cv, value) { gl.uniform4iv(location, value); },
    uint(gl, location, _cv, value) { gl.uniform1uiv(location, value); },
    uvec2(gl, location, _cv, value) { gl.uniform2uiv(location, value); },
    uvec3(gl, location, _cv, value) { gl.uniform3uiv(location, value); },
    uvec4(gl, location, _cv, value) { gl.uniform4uiv(location, value); },
    bool(gl, location, _cv, value) { gl.uniform1iv(location, value); },
    bvec2(gl, location, _cv, value) { gl.uniform2iv(location, value); },
    bvec3(gl, location, _cv, value) { gl.uniform3iv(location, value); },
    bvec4(gl, location, _cv, value) { gl.uniform4iv(location, value); },
    sampler2D(gl, location, _cv, value) { gl.uniform1iv(location, value); },
    samplerCube(gl, location, _cv, value) { gl.uniform1iv(location, value); },
    sampler2DArray(gl, location, _cv, value) { gl.uniform1iv(location, value); },
};
export function syncUniforms(group, uniformData, ud, uv, renderer) {
    let textureCount = 0;
    let v;
    let cv;
    const gl = renderer.gl;
    for (const i in group.uniforms) {
        const data = uniformData[i];
        const uvi = uv[i];
        const udi = ud[i];
        const gu = group.uniforms[i];
        if (!data) {
            if (gu.group === true) // strict check to desambiguate from Array.group
             {
                renderer.shader.syncUniformGroup(uvi);
            }
            continue;
        }
        if (data.type === 'float' && data.size === 1 && !data.isArray) {
            if (uvi !== udi.value) {
                udi.value = uvi;
                gl.uniform1f(udi.location, uvi);
            }
        }
        else if (data.type === 'bool' && data.size === 1 && !data.isArray) {
            if (uvi !== udi.value) {
                udi.value = uvi;
                gl.uniform1i(udi.location, Number(uvi));
            }
        }
        else if ((data.type === 'sampler2D' || data.type === 'samplerCube' || data.type === 'sampler2DArray') && data.size === 1 && !data.isArray) 
        {
            renderer.texture.bind(uvi, textureCount);
            if (udi.value !== textureCount) {
                udi.value = textureCount;
                gl.uniform1i(udi.location, textureCount);
            }
            textureCount++;
        }
        else if (data.type === 'mat3' && data.size === 1 && !data.isArray) {
            if (gu.a !== undefined) {
                gl.uniformMatrix3fv(udi.location, false, uvi.toArray(true));
            }
            else {
                gl.uniformMatrix3fv(udi.location, false, uvi);
            }
        }
        else if (data.type === 'vec2' && data.size === 1 && !data.isArray) {
            if (gu.x !== undefined) {
                cv = udi.value;
                v = uvi;
                if (cv[0] !== v.x || cv[1] !== v.y) {
                    cv[0] = v.x;
                    cv[1] = v.y;
                    gl.uniform2f(udi.location, v.x, v.y);
                }
            }
            else {
                cv = udi.value;
                v = uvi;
                if (cv[0] !== v[0] || cv[1] !== v[1]) {
                    cv[0] = v[0];
                    cv[1] = v[1];
                    gl.uniform2f(udi.location, v[0], v[1]);
                }
            }
        }
        else if (data.type === 'vec4' && data.size === 1 && !data.isArray) {
            if (gu.width !== undefined) {
                cv = udi.value;
                v = uvi;
                if (cv[0] !== v.x || cv[1] !== v.y || cv[2] !== v.width || cv[3] !== v.height) {
                    cv[0] = v.x;
                    cv[1] = v.y;
                    cv[2] = v.width;
                    cv[3] = v.height;
                    gl.uniform4f(udi.location, v.x, v.y, v.width, v.height);
                }
            }
            else {
                cv = udi.value;
                v = uvi;
                if (cv[0] !== v[0] || cv[1] !== v[1] || cv[2] !== v[2] || cv[3] !== v[3]) {
                    cv[0] = v[0];
                    cv[1] = v[1];
                    cv[2] = v[2];
                    cv[3] = v[3];
                    gl.uniform4f(udi.location, v[0], v[1], v[2], v[3]);
                }
            }
        }
        else {
            const funcArray = (data.size === 1) && !data.isArray ? GLSL_TO_SINGLE_SETTERS : GLSL_TO_ARRAY_SETTERS;
            funcArray[data.type].call(null, gl, udi.location, udi.value, uvi);
        }
    }
}

// ---- [CUSTOM 2026-11-29] a planned sync for uniform groups whose key set never changes --------------------------------
// (owner: 120 fps at least on a full, busy board; the Chrome trace of a busy fight: 9 % of the main thread in the sync
// above — an official effect's ~35 uniforms × ~190 effect draws a frame, each uniform four keyed lookups (uniformData[i],
// ud[i], uv[i], group.uniforms[i]) and a chain of string comparisons on its type.)
// A group marked `_spFast` (render/ofx/player.js: a batch's own group, its keys fixed when its shader is made) is synced
// from a plan built once per GL program: each entry holds its uniform's cached-value record and a kind code, so a sync
// is one lookup (the value) and one switch per uniform. Every branch does exactly what the upstream code above does for
// that kind. Any other group keeps the upstream sync.
const K_SKIP = 0, K_FLOAT = 1, K_BOOL = 2, K_SAMPLER = 3, K_MAT3 = 4, K_VEC2 = 5, K_VEC4 = 6, K_FN = 7;
function buildPlan(group, uniformData, ud) {
    const plan = [];
    for (const i in group.uniforms) {
        const data = uniformData[i];
        if (!data) { plan.push({ k: K_SKIP, name: i, udi: null, fn: null }); continue; }
        const single = data.size === 1 && !data.isArray;
        let k = K_FN, fn = null;
        if (data.type === 'float' && single) k = K_FLOAT;
        else if (data.type === 'bool' && single) k = K_BOOL;
        else if ((data.type === 'sampler2D' || data.type === 'samplerCube' || data.type === 'sampler2DArray') && single) k = K_SAMPLER;
        else if (data.type === 'mat3' && single) k = K_MAT3;
        else if (data.type === 'vec2' && single) k = K_VEC2;
        else if (data.type === 'vec4' && single) k = K_VEC4;
        else fn = (single ? GLSL_TO_SINGLE_SETTERS : GLSL_TO_ARRAY_SETTERS)[data.type];
        plan.push({ k, name: i, udi: ud[i], fn });
    }
    return plan;
}
export function syncUniformsPlanned(group, glProgram, programUniformData, renderer) {
    let p = group._spPlan;
    if (!p || p.glProgram !== glProgram) p = group._spPlan = { glProgram, plan: buildPlan(group, programUniformData, glProgram.uniformData) };
    const plan = p.plan, uv = group.uniforms, gl = renderer.gl;
    let textureCount = 0, cv, v;
    for (let n = 0; n < plan.length; n++) {
        const e = plan[n], uvi = uv[e.name], udi = e.udi;
        switch (e.k) {
            case K_SKIP: if (uvi && uvi.group === true) renderer.shader.syncUniformGroup(uvi); break;
            case K_FLOAT: if (uvi !== udi.value) { udi.value = uvi; gl.uniform1f(udi.location, uvi); } break;
            case K_BOOL: if (uvi !== udi.value) { udi.value = uvi; gl.uniform1i(udi.location, Number(uvi)); } break;
            case K_SAMPLER:
                renderer.texture.bind(uvi, textureCount);
                if (udi.value !== textureCount) { udi.value = textureCount; gl.uniform1i(udi.location, textureCount); }
                textureCount++;
                break;
            case K_MAT3: gl.uniformMatrix3fv(udi.location, false, uvi.a !== undefined ? uvi.toArray(true) : uvi); break;
            case K_VEC2:
                cv = udi.value; v = uvi;
                if (v.x !== undefined) { if (cv[0] !== v.x || cv[1] !== v.y) { cv[0] = v.x; cv[1] = v.y; gl.uniform2f(udi.location, v.x, v.y); } }
                else if (cv[0] !== v[0] || cv[1] !== v[1]) { cv[0] = v[0]; cv[1] = v[1]; gl.uniform2f(udi.location, v[0], v[1]); }
                break;
            case K_VEC4:
                cv = udi.value; v = uvi;
                if (v.width !== undefined) { if (cv[0] !== v.x || cv[1] !== v.y || cv[2] !== v.width || cv[3] !== v.height) { cv[0] = v.x; cv[1] = v.y; cv[2] = v.width; cv[3] = v.height; gl.uniform4f(udi.location, v.x, v.y, v.width, v.height); } }
                else if (cv[0] !== v[0] || cv[1] !== v[1] || cv[2] !== v[2] || cv[3] !== v[3]) { cv[0] = v[0]; cv[1] = v[1]; cv[2] = v[2]; cv[3] = v[3]; gl.uniform4f(udi.location, v[0], v[1], v[2], v[3]); }
                break;
            default: e.fn.call(null, gl, udi.location, udi.value, uvi);
        }
    }
}

export function installPixiNoEval(PIXI) {
  Object.assign(PIXI.ShaderSystem.prototype, {
    systemCheck() {},
    syncUniforms(group, glProgram) {
      if (group._spFast === true) syncUniformsPlanned(group, glProgram, this.shader.program.uniformData, this.renderer);
      else syncUniforms(group, this.shader.program.uniformData, glProgram.uniformData, group.uniforms, this.renderer);
    },
  });
}
