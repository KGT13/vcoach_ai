import * as ort from 'onnxruntime-web';

// Initialize ONNX WebAssembly
// Important: this path needs to point to the correct ONNX runtime WASM redistributable for the installed version
ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/";
ort.env.wasm.numThreads = navigator.hardwareConcurrency || 4;

export type Keypoint = { x: number; y: number; score: number };
export type BBox = [number, number, number, number]; // x1, y1, x2, y2

export interface Detection {
  bbox: BBox;
  score: number;
  classMatch: number; 
  keypoints: Keypoint[];
}

export class YoloPoseEngine {
  private session: ort.InferenceSession | null = null;
  public inputShape: [number, number, number, number] = [1, 3, 640, 640];
  // Pre-allocate buffer to avoid GC pressure every frame (~1.2MB)
  private inputBuffer: Float32Array = new Float32Array(3 * 640 * 640);
  
  async loadModel(url: string, onProgress?: (p: number) => void) {
    try {
        const response = await fetch(url);
        const arrayBuffer = await response.arrayBuffer();
        
        this.session = await ort.InferenceSession.create(arrayBuffer, {
          executionProviders: ['wasm']
        });
        return true;
    } catch(e) {
        console.error("Error loading model: ", e);
        throw e;
    }
  }

  preprocess(imageData: ImageData): ort.Tensor {
    const { data } = imageData;
    const netSize = 640 * 640;
    const buf = this.inputBuffer;
    const rOff = 0, gOff = netSize, bOff = netSize * 2;

    // CHW format, normalized 0-1, using direct stride arithmetic
    for (let i = 0, srcIdx = 0; i < netSize; i++, srcIdx += 4) {
        buf[rOff + i] = data[srcIdx] * 0.00392156862; // 1/255
        buf[gOff + i] = data[srcIdx + 1] * 0.00392156862;
        buf[bOff + i] = data[srcIdx + 2] * 0.00392156862;
    }

    return new ort.Tensor('float32', buf, this.inputShape);
  }

  iou(box1: BBox, box2: BBox) {
     const [x1,y1,x2,y2] = box1;
     const [bx1,by1,bx2,by2] = box2;
     
     const xA = Math.max(x1, bx1);
     const yA = Math.max(y1, by1);
     const xB = Math.min(x2, bx2);
     const yB = Math.min(y2, by2);
     
     const interArea = Math.max(0, xB - xA) * Math.max(0, yB - yA);
     const box1Area = (x2 - x1) * (y2 - y1);
     const box2Area = (bx2 - bx1) * (by2 - by1);
     
     return interArea / (box1Area + box2Area - interArea);
  }

  nms(boxes: Detection[], iouThreshold: number): Detection[] {
    boxes.sort((a,b) => b.score - a.score);
    const selected: Detection[] = [];
    
    for (const box of boxes) {
        let shouldSelect = true;
        for (const selectedBox of selected) {
            if (this.iou(box.bbox, selectedBox.bbox) > iouThreshold) {
                shouldSelect = false;
                break;
            }
        }
        if (shouldSelect) {
            selected.push(box);
        }
    }
    return selected;
  }

  async detect(imageData: ImageData, confidenceThreshold = 0.5, iouThreshold = 0.45, debugCb?: (log: string) => void): Promise<Detection[]> {
     if (!this.session) return [];
     
     const tensor = this.preprocess(imageData);
     const feeds: Record<string, ort.Tensor> = {};
     feeds[this.session.inputNames[0]] = tensor;
     
     let results;
     try {
       results = await this.session.run(feeds);
     } catch(e) {
       console.error("Inference failed", e);
       if (debugCb) debugCb("Inference Exception: " + String(e));
       return [];
     }
     
     const output = results[this.session.outputNames[0]];
     const outputData = output.data as Float32Array;
     
     const dims = output.dims; // [1, 56, 8400]
     if (dims.length !== 3) {
         if (debugCb) debugCb("Wrong dims: " + JSON.stringify(dims));
         return [];
     }
     
     const numRows = dims[1]; 
     const numCols = dims[2]; 
     
     const detections: Detection[] = [];
     let maxObjScore = 0;
     
     for (let col = 0; col < numCols; col++) {
         const score = outputData[4 * numCols + col];
         if (score > maxObjScore) maxObjScore = score;
         
         if (score < confidenceThreshold) continue;
         
         const cx = outputData[0 * numCols + col];
         const cy = outputData[1 * numCols + col];
         const w = outputData[2 * numCols + col];
         const h = outputData[3 * numCols + col];
         
         const keypoints: Keypoint[] = [];
         
         // 17 Keypoints * 3 values
         for (let k = 0; k < 17; k++) {
             const baseRow = 5 + k * 3;
             const kx = outputData[(baseRow) * numCols + col];
             const ky = outputData[(baseRow + 1) * numCols + col];
             const kscore = outputData[(baseRow + 2) * numCols + col];
             keypoints.push({ x: kx, y: ky, score: kscore });
         }
         
         detections.push({
             bbox: [cx - w/2, cy - h/2, cx + w/2, cy + h/2],
             score,
             classMatch: 0,
             keypoints
         });
     }
     
     if (debugCb) {
        debugCb(`Dims: ${JSON.stringify(dims)}, MaxScore: ${maxObjScore.toFixed(3)}, ValidDets: ${detections.length}`);
     }
     
     return this.nms(detections, iouThreshold);
  }
}
