import { exportManifold, exportStl } from "./export";
import type { Manifold } from "manifold-3d";

type Result = {
  tmfBlob: Blob;
  tmfFilename: string;
  stlBlob: Blob;
  stlFilename: string;
};

// Exports both 3MF and STL Blobs from a single Manifold build when ready
export class TMFLoader {
  private loading?: { result?: Result };

  load(manifoldP: Promise<Manifold>, baseFilename: string) {
    this.loading = {};
    const loading = this.loading;
    manifoldP.then((manifold) => {
      loading.result = {
        tmfBlob: exportManifold(manifold),
        tmfFilename: `${baseFilename}.3mf`,
        stlBlob: exportStl(manifold),
        stlFilename: `${baseFilename}.stl`,
      };
    });
  }

  take(): undefined | Result {
    const result = this.loading?.result;
    if (result !== undefined) {
      this.loading = undefined;
    }
    return result;
  }
}
