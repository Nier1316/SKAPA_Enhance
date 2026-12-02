import {
  fileForContentTypes,
  FileForRelThumbnail,
  to3dmodel,
} from "@jscadui/3mf-export";
import type { Manifold } from "manifold-3d";

import * as THREE from "three";
import { strToU8, Zippable, zipSync } from "fflate";

interface To3MF {
  meshes: Array<Mesh3MF>;
  components: [];
  items: [{ objectID: string }];
  precision: number;
  header: Header;
}

interface Mesh3MF {
  id: string;
  vertices: Float32Array;
  indices: Uint32Array;
  name?: string;
}

interface Header {
  unit?: "micron" | "millimeter" | "centimeter" | "inch" | "foot" | "meter";
  title?: string;
  author?: string;
  description?: string;
  application?: string;
  creationDate?: string;
  license?: string;
  modificationDate?: string;
}

export function exportManifold(manifold: Manifold): Blob {
  const manifoldMesh = manifold.getMesh();

  const vertices =
    manifoldMesh.numProp === 3
      ? manifoldMesh.vertProperties
      : new Float32Array(manifoldMesh.numVert * 3);

  if (manifoldMesh.numProp > 3) {
    for (let i = 0; i < manifoldMesh.numVert; ++i) {
      for (let j = 0; j < 3; ++j)
        vertices[i * 3 + j] =
          manifoldMesh.vertProperties[i * manifoldMesh.numProp + j];
    }
  }

  const objectID = "1"; // ID of the object containing the mesh; starts at 1

  const to3mf: To3MF = {
    meshes: [{ vertices, indices: manifoldMesh.triVerts, id: objectID }],
    components: [],
    items: [{ objectID }],
    precision: 7,

    header: {
      unit: "millimeter",
      title: "skapa-ikea-skadis",
      description: "",
      application: "",
    },
  };

  const model = to3dmodel(to3mf);

  const files: Zippable = {};

  const fileForRelThumbnail = new FileForRelThumbnail();
  fileForRelThumbnail.add3dModel("/3D/3dmodel.model"); // OPC part name, must start with slash
  files["3D/3dmodel.model"] = strToU8(model); // path in zip, does not start with slash
  files[fileForContentTypes.name] = strToU8(fileForContentTypes.content);
  files[fileForRelThumbnail.name] = strToU8(fileForRelThumbnail.content);
  const zipFile = zipSync(files);

  return new Blob([zipFile], {
    type: "application/vnd.ms-package.3dmanufacturing-3dmodel+xml",
  });
}

export function exportStl(manifold: Manifold): Blob {
  const m = manifold.getMesh();
  const triCount = m.triVerts.length / 3;
  const numProp = m.numProp;
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const header = "SKAPA Enhance binary STL";
  for (let i = 0; i < header.length; i++) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const i0 = m.triVerts[t * 3 + 0] * numProp;
    const i1 = m.triVerts[t * 3 + 1] * numProp;
    const i2 = m.triVerts[t * 3 + 2] * numProp;

    const x0 = m.vertProperties[i0],
      y0 = m.vertProperties[i0 + 1],
      z0 = m.vertProperties[i0 + 2];
    const x1 = m.vertProperties[i1],
      y1 = m.vertProperties[i1 + 1],
      z1 = m.vertProperties[i1 + 2];
    const x2 = m.vertProperties[i2],
      y2 = m.vertProperties[i2 + 1],
      z2 = m.vertProperties[i2 + 2];

    const ux = x1 - x0,
      uy = y1 - y0,
      uz = z1 - z0;
    const vx = x2 - x0,
      vy = y2 - y0,
      vz = z2 - z0;

    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 0) {
      nx /= len;
      ny /= len;
      nz /= len;
    }

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);

    view.setFloat32(offset + 12, x0, true);
    view.setFloat32(offset + 16, y0, true);
    view.setFloat32(offset + 20, z0, true);

    view.setFloat32(offset + 24, x1, true);
    view.setFloat32(offset + 28, y1, true);
    view.setFloat32(offset + 32, z1, true);

    view.setFloat32(offset + 36, x2, true);
    view.setFloat32(offset + 40, y2, true);
    view.setFloat32(offset + 44, z2, true);

    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return new Blob([buffer], { type: "model/stl" });
}

export function mesh2geometry(manifold: Manifold): THREE.BufferGeometry {
  const mesh = manifold.getMesh();
  const geometry = new THREE.BufferGeometry();
  const verts: Float32Array = new Float32Array(3 * mesh.triVerts.length);

  // List the indices, and for each copy the original vertex.
  // This allows use to use computeVertexNormals in three.js.
  mesh.triVerts.forEach((ix, i) => {
    verts[3 * i + 0] = mesh.vertProperties[3 * ix + 0];
    verts[3 * i + 1] = mesh.vertProperties[3 * ix + 1];
    verts[3 * i + 2] = mesh.vertProperties[3 * ix + 2];
  });

  geometry.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  return geometry;
}
