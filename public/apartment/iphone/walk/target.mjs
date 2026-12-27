// Find the closest triangle along a unit ray, in the same world space as
// the camera. The colored backing and mirror shaders don't write scan depth.
function meshDistance(meshes) {
  const triangles = meshes.map(mesh => {
    const p = [], f = [];
    mesh.getPositions(p);
    mesh.getIndices(f);
    return {p, f};
  });
  return ([x,y,z], [u,v,w], normal) => {
    let nearest = Infinity;
    for (const {p,f} of triangles) {
      for (let i=0; i<f.length; i+=3) {
        const a=f[i]*3, b=f[i+1]*3, c=f[i+2]*3;
        const ax=p[b]-p[a], ay=p[b+1]-p[a+1], az=p[b+2]-p[a+2];
        const bx=p[c]-p[a], by=p[c+1]-p[a+1], bz=p[c+2]-p[a+2];
        const hx=v*bz-w*by, hy=w*bx-u*bz, hz=u*by-v*bx;
        const det=ax*hx+ay*hy+az*hz;
        if (Math.abs(det)<1e-10) continue;
        const sx=x-p[a], sy=y-p[a+1], sz=z-p[a+2];
        const r=(sx*hx+sy*hy+sz*hz)/det;
        if (r<0 || r>1) continue;
        const qx=sy*az-sz*ay, qy=sz*ax-sx*az, qz=sx*ay-sy*ax;
        const t=(u*qx+v*qy+w*qz)/det;
        if (t<0 || r+t>1) continue;
        const d=(bx*qx+by*qy+bz*qz)/det;
        if (d>.05 && d<nearest) {
          nearest=d;
          normal?.set(ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx).normalize();
        }
      }
    }
    return nearest;
  };
}

export function targeting({app, camera}, surfaces, picker) {
  const meshes = [];
  for (const name of ['1045 · walls, floors and ceilings', ...surfaces.mirrors.map(m => m.name+' mirror')]) {
    const entity = app.root.findByName(name);
    for (const instance of entity?.render?.meshInstances ?? []) {
      instance.pick = false;
      meshes.push(instance.mesh);
    }
  }
  const distance = meshDistance(meshes);
  const cam = camera.camera;
  const xyz = p => [p.x,p.y,p.z];
  const marker = document.getElementById('glint');
  let anchor;
  function hide() {
    anchor = null;
    marker.hidden = true;
  }
  marker.onanimationend = e => { if (e.animationName === 'glint-fade') hide(); };
  function follow() {
    if (!anchor) return;
    const p = cam.worldToScreen(anchor.point);
    if (p.z <= 0) return hide();
    // Project a short tangent on the picked surface. Keep the central dot
    // round, even when the streak is foreshortened on a receding wall.
    const q = cam.worldToScreen(anchor.tip);
    const dx = q.x-p.x, dy = q.y-p.y;
    marker.style.transform = 'translate3d('+p.x+'px,'+p.y+'px,0) rotate('+Math.atan2(dy,dx)+'rad)';
    marker.style.setProperty('--span', Math.min(40, 2*Math.hypot(dx,dy))+'px');
  }
  return {
    hide, follow,
    clear(from, to) {
      const ray = to.map((n,i) => n-from[i]);
      const length = Math.hypot(...ray);
      return distance(from,ray.map(n => n/length)) >= length-.06;
    },
    async pick(x,y) {
      const eye = camera.getPosition().clone();
      const ray = cam.screenToWorld(x,y,1).sub(eye).normalize();
      const normal = ray.clone();
      const backing = distance(xyz(eye), xyz(ray), normal);
      let hit;
      try {
        hit = await picker?.pickSurface(x/innerWidth,y/innerHeight);
      } catch (error) {
        console.warn('Using apartment backing for this tap', error);
      }
      const depth = hit?.position.distance(eye);
      const d = depth > .05 ? Math.min(depth,backing) : backing;
      if (!(d < 15)) return null;
      if (depth === d) normal.copy(hit.normal);
      const point = eye.add(ray.mulScalar(d));
      const tangent = camera.right.clone();
      tangent.sub(normal.mulScalar(tangent.dot(normal))).normalize();
      const pixel = 2 * camera.forward.dot(ray) * Math.tan(cam.fov*Math.PI/360) / innerHeight;
      const tip = point.clone().add(tangent.mulScalar(17*pixel));
      return {point, tip, focus:xyz(point)};
    },
    pin(hit) {
      anchor = hit;
      marker.hidden = false;
      follow();
    }
  };
}
