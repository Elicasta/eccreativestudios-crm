import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function readResources({ mock = false } = {}) {
  const freeRamMb = Math.round(os.freemem() / 1024 / 1024);
  const totalRamMb = Math.round(os.totalmem() / 1024 / 1024);
  if (mock) {
    return {
      freeRamMb,
      totalRamMb,
      freeVramMb: 12000,
      totalVramMb: 16384,
      gpuBusy: false,
      gpuName: "Mock RTX 4060 Ti",
      loadedModels: [],
    };
  }
  try {
    const { stdout } = await execFileAsync("nvidia-smi", [
      "--query-gpu=name,memory.total,memory.free,utilization.gpu",
      "--format=csv,noheader,nounits",
    ]);
    const [name, total, free, util] = stdout.trim().split(",").map((part) => part.trim());
    return {
      freeRamMb,
      totalRamMb,
      gpuName: name,
      totalVramMb: Number(total),
      freeVramMb: Number(free),
      gpuBusy: Number(util) > 35,
      loadedModels: [],
    };
  } catch {
    return {
      freeRamMb,
      totalRamMb,
      freeVramMb: 0,
      totalVramMb: 0,
      gpuBusy: false,
      gpuName: "GPU unavailable",
      loadedModels: [],
    };
  }
}
