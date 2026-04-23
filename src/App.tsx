/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { YoloPoseEngine, Detection, Keypoint } from './lib/yolo';
import { ExerciseCoach, ExerciseConfig, EXERCISES } from './lib/coach';
import { Dumbbell, Loader2, AlertCircle, ChevronDown } from 'lucide-react';

// Use local quantized (int8) model from the public/ directory for instant loading
const YOLO_MODEL_URL = '/model_quantized.onnx';

const KEYPOINT_PAIRS = [
  [0, 1], [0, 2], [1, 3], [2, 4], // Head
  [5, 6], // Shoulders
  [5, 7], [7, 9], // Left Arm
  [6, 8], [8, 10], // Right Arm
  [5, 11], [6, 12], // Torso
  [11, 12], // Hips
  [11, 13], [13, 15], // Left Leg
  [12, 14], [14, 16], // Right Leg
];

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isModelLoading, setIsModelLoading] = useState(true);
  const [modelError, setModelError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('Loading AI model...');
  const [reps, setReps] = useState(0);
  const [debugLog, setDebugLog] = useState<string>('Booting...');
  const [selectedExercise, setSelectedExercise] = useState<ExerciseConfig>(EXERCISES[0]);
  const [showExerciseMenu, setShowExerciseMenu] = useState(false);

  const engineRef = useRef<YoloPoseEngine | null>(null);
  const coachRef = useRef<ExerciseCoach | null>(null);
  const isRunning = useRef(true);

  const handleExerciseChange = useCallback((exercise: ExerciseConfig) => {
    setSelectedExercise(exercise);
    setShowExerciseMenu(false);
    if (coachRef.current) {
      coachRef.current.setExercise(exercise);
      setReps(0);
      setFeedback('Ready! Stand in frame.');
    }
  }, []);

  // Initialize YOLO and WebCam
  useEffect(() => {
    // Reset running flag on each mount (critical for React StrictMode double-mount)
    isRunning.current = true;
    let cancelled = false;
    let stream: MediaStream | null = null;

    const init = async () => {
      try {
        // Only load model if not already loaded
        if (!engineRef.current) {
          const engine = new YoloPoseEngine();
          await engine.loadModel(YOLO_MODEL_URL);
          if (cancelled) return; // Component unmounted during load
          engineRef.current = engine;
        }
        if (!coachRef.current) {
          coachRef.current = new ExerciseCoach(selectedExercise);
        }
        if (cancelled) return;
        setIsModelLoading(false);
        setFeedback('Model loaded. Waiting for camera...');

        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          stream = await navigator.mediaDevices.getUserMedia({ 
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } 
          });
          if (cancelled) {
            stream.getTracks().forEach(t => t.stop());
            return;
          }
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.onloadedmetadata = () => {
              videoRef.current?.play();
              setFeedback('Ready! Step into frame.');
              startInferenceLoop();
            };
          }
        } else {
            setModelError('Camera not accessible.');
        }
      } catch (err: any) {
        if (cancelled) return;
        setIsModelLoading(false);
        setModelError(err.message || 'Failed to initialize.');
      }
    };

    init();

    return () => {
      cancelled = true;
      isRunning.current = false;
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
      } else {
        const existingStream = videoRef.current?.srcObject as MediaStream;
        existingStream?.getTracks().forEach(t => t.stop());
      }
    };
  }, []);

  const startInferenceLoop = async () => {
    // Off-screen canvas to extract 640x640 frame for YOLO
    const offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = 640;
    offscreenCanvas.height = 640;
    const offscreenCtx = offscreenCanvas.getContext('2d', { willReadFrequently: true });

    const run = async () => {
      if (!isRunning.current) return;
      if (!videoRef.current || !canvasRef.current || !engineRef.current || !offscreenCtx) {
        setTimeout(run, 16);
        return;
      }

      if (videoRef.current.readyState === videoRef.current.HAVE_ENOUGH_DATA) {
        // Prepare canvas overlay sizes
        const videoWidth = videoRef.current.videoWidth;
        const videoHeight = videoRef.current.videoHeight;
        
        if (canvasRef.current.width !== videoWidth) {
           canvasRef.current.width = videoWidth;
           canvasRef.current.height = videoHeight;
        }

        // We must draw a proportional center-crop to avoid squishing the person and breaking AI aspect ratios
        const size = Math.min(videoWidth, videoHeight);
        const startX = (videoWidth - size) / 2;
        const startY = (videoHeight - size) / 2;

        // Draw current video frame center to exactly 640x640
        offscreenCtx.drawImage(
          videoRef.current, 
          startX, startY, size, size, // source center-crop
          0, 0, 640, 640              // destination 640x640
        );
        const imageData = offscreenCtx.getImageData(0, 0, 640, 640);

        // Run inference
        const detections = await engineRef.current.detect(imageData, 0.25, 0.45, (log) => setDebugLog(log));

        // Update Coach Logic
        if (detections.length > 0 && coachRef.current) {
            // Find person with highest score
            const bestPerson = detections[0]; 
            const state = coachRef.current.update(bestPerson.keypoints);
            setReps(state.reps);
            setFeedback(state.feedback + (state.currentAngle ? ` (Angle: ${Math.round(state.currentAngle)}°)` : ''));
            drawSkeleton(bestPerson, videoWidth, videoHeight, startX, startY, size);
        } else {
            // clear canvas if no detections
            const ctx = canvasRef.current.getContext('2d');
            if (ctx) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
            setFeedback('No person detected in frame');
        }
      }
      
      // Run next frame immediately — inference is the bottleneck, no need to wait for vsync
      setTimeout(run, 0);
    };
    run();
  };

  const drawSkeleton = (detection: Detection, vidWidth: number, vidHeight: number, startX: number, startY: number, size: number) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, vidWidth, vidHeight);
    
    // Reverse Map from 0-640 YOLO space back onto the un-squished padded video space!
    const mapX = (x: number) => startX + (x / 640) * size;
    const mapY = (y: number) => startY + (y / 640) * size;

    // Draw box
    const [x1, y1, x2, y2] = detection.bbox;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 3;
    ctx.strokeRect(mapX(x1), mapY(y1), mapX(x2) - mapX(x1), mapY(y2) - mapY(y1));

    // Draw Keypoint connections
    ctx.strokeStyle = '#E0FF00';
    ctx.lineWidth = 3;
    KEYPOINT_PAIRS.forEach(([i, j]) => {
      const p1 = detection.keypoints[i];
      const p2 = detection.keypoints[j];
      if (p1 && p2 && p1.score > 0.25 && p2.score > 0.25) {
        ctx.beginPath();
        ctx.moveTo(mapX(p1.x), mapY(p1.y));
        ctx.lineTo(mapX(p2.x), mapY(p2.y));
        ctx.stroke();
      }
    });

    // Draw Keypoints
    ctx.fillStyle = '#E0FF00';
    detection.keypoints.forEach((kp) => {
      if (kp.score > 0.25) {
        ctx.beginPath();
        ctx.arc(mapX(kp.x), mapY(kp.y), 6, 0, 2 * Math.PI);
        ctx.fill();
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white font-sans flex flex-col p-4 md:p-6 w-full mx-auto xl:max-w-[1280px]">
      <header className="flex flex-col md:flex-row md:justify-between md:items-end mb-8 gap-6">
        <div>
          <h1 className="text-3xl md:text-[40px] font-black leading-none tracking-tighter text-[#E0FF00]">V.COACH</h1>
          <p className="text-[10px] md:text-xs font-mono opacity-50 uppercase tracking-widest mt-1">WASM Runtime : YOLO-v8_Nano_Active</p>
        </div>
        <div className="flex w-full md:w-auto justify-between md:justify-end gap-4 md:gap-12 text-left md:text-right">
          <div>
            <p className="text-[10px] uppercase opacity-40 mb-1">Status</p>
            <p className="text-xl md:text-2xl font-bold">{isModelLoading ? 'LOADING...' : 'ACTIVE'}</p>
          </div>

          {/* Exercise selector dropdown */}
          <div className="relative">
            <p className="text-[10px] uppercase opacity-40 mb-1">Exercise</p>
            <button 
              id="exercise-selector"
              onClick={() => setShowExerciseMenu(!showExerciseMenu)}
              className="text-xl md:text-2xl font-bold flex items-center gap-2 md:justify-end uppercase cursor-pointer hover:text-[#E0FF00] transition-colors"
            >
              <span className="text-xl">{selectedExercise.emoji}</span>
              {selectedExercise.name}
              <ChevronDown className={`w-4 h-4 opacity-50 transition-transform ${showExerciseMenu ? 'rotate-180' : ''}`} />
            </button>

            {showExerciseMenu && (
              <div className="absolute right-0 top-full mt-2 z-50 bg-[#1A1A1A] border border-white/10 rounded-2xl overflow-hidden shadow-2xl shadow-black/50 min-w-[260px] origin-top-right">
                <div className="p-2">
                  {EXERCISES.map((exercise) => (
                    <button
                      key={exercise.id}
                      id={`exercise-option-${exercise.id}`}
                      onClick={() => handleExerciseChange(exercise)}
                      className={`w-full text-left px-4 py-3 rounded-xl flex items-center gap-3 transition-all cursor-pointer
                        ${selectedExercise.id === exercise.id 
                          ? 'bg-[#E0FF00] text-black' 
                          : 'hover:bg-white/5 text-white'
                        }`}
                    >
                      <span className="text-xl shrink-0">{exercise.emoji}</span>
                      <div className="min-w-0">
                        <p className="font-bold text-sm uppercase tracking-wide">{exercise.name}</p>
                        <p className={`text-[10px] uppercase tracking-wider ${
                          selectedExercise.id === exercise.id ? 'text-black/50' : 'text-white/40'
                        }`}>
                          {exercise.description}
                        </p>
                      </div>
                      {selectedExercise.id === exercise.id && (
                        <div className="ml-auto shrink-0 w-2 h-2 rounded-full bg-black" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 w-full">
        {/* Left Side: Video Canvas */}
        <div className="lg:col-span-8 relative bg-[#1A1A1A] rounded-3xl overflow-hidden border border-white/10 h-[50vh] lg:h-auto min-h-[300px] md:min-h-[400px]">
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent z-10 pointer-events-none"></div>
          
          {isModelLoading && !modelError && (
             <div className="absolute inset-0 flex items-center justify-center bg-[#111] z-20 border-4 border-white/5">
                <div className="w-full h-full opacity-40 flex items-center justify-center">
                  <div className="w-48 h-48 border border-white/20 rounded-full flex items-center justify-center relative animate-pulse">
                     <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2">
                        <Loader2 className="animate-spin text-[#E0FF00] w-12 h-12" />
                     </div>
                    <div className="w-32 h-32 border border-white/10 rounded-full"></div>
                  </div>
                </div>
                <div className="absolute bottom-8 left-8">
                  <div className="bg-[#E0FF00] text-black px-4 py-2 font-black text-xl mb-2 inline-block skew-x-[-12deg]">
                    INITIALIZING AI
                  </div>
                  <p className="text-white/70 font-medium">Downloading ONNX Model (Browser-side)...</p>
                </div>
             </div>
          )}

          {modelError && (
             <div className="absolute inset-0 flex items-center justify-center bg-[#111] z-20 border-4 border-red-500/20">
                <div className="w-full h-full opacity-40 flex items-center justify-center">
                  <div className="w-48 h-48 border border-red-500/20 rounded-full flex items-center justify-center relative">
                     <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2">
                        <AlertCircle className="text-red-500 w-12 h-12" />
                     </div>
                  </div>
                </div>
                <div className="absolute bottom-8 left-8">
                  <div className="bg-red-500 text-black px-4 py-2 font-black text-xl mb-2 inline-block skew-x-[-12deg]">
                    SYSTEM FAILURE
                  </div>
                  <p className="text-white/70 font-medium">{modelError}</p>
                </div>
             </div>
          )}

          {/* Video element - keep it visually muted but capturing */}
          <video 
            ref={videoRef}
            className="absolute inset-0 w-full h-full object-contain transform -scale-x-100"
            playsInline
            muted
          />
          
          {/* Overlay canvas for Skeleton */}
          <canvas 
            ref={canvasRef}
            className="absolute inset-0 w-full h-full object-contain transform -scale-x-100 pointer-events-none z-20"
          />

          {!isModelLoading && !modelError && (
              <>
              <div className="absolute bottom-8 left-8 z-30">
                <div className="bg-[#E0FF00] text-black px-4 py-2 font-black text-xl mb-2 inline-block skew-x-[-12deg]">
                  {reps > 0 ? "FORM ANALYSIS: OPTIMAL" : "STANDBY"}
                </div>
                <p className="text-white/70 font-medium uppercase">{feedback}</p>
              </div>
    
              <div className="absolute top-8 right-8 z-30">
                <div className="flex items-center gap-2 bg-black/50 backdrop-blur px-3 py-1.5 rounded-full border border-white/10">
                  <div className="w-2 h-2 rounded-full bg-red-500 animate-[pulse_2s_ease-in-out_infinite]"></div>
                  <span className="text-[10px] font-mono uppercase tracking-widest">Camera Feed</span>
                </div>
              </div>
              </>
          )}
        </div>

        {/* Right Side: Coach Dashboard */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          <div className="bg-[#E0FF00] p-8 rounded-3xl flex flex-col justify-between shrink-0 h-auto">
            <div>
              <p className="text-black text-xs font-black uppercase tracking-wider mb-0">Current Reps</p>
              <h2 className="text-black text-[120px] md:text-[140px] font-black leading-[0.8] tracking-tighter">{reps}</h2>
            </div>
            <div className="mt-8">
              <p className="text-black/60 font-bold text-sm">GOAL: {selectedExercise.goalLabel}</p>
              <div className="w-full bg-black/10 h-1.5 mt-2 rounded-full overflow-hidden">
                <div 
                  className="bg-black h-full transition-all duration-300 ease-out" 
                  style={{ width: `${Math.min(reps * 10, 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex-1 bg-[#1A1A1A] p-8 rounded-3xl border border-white/10 flex flex-col">
            <p className="text-[10px] uppercase opacity-40 font-bold tracking-[0.2em] mb-4">Real-time Feedback</p>
            
            <div className="space-y-6">
              <div className="border-l-4 border-[#E0FF00] pl-4 py-1">
                <p className="text-xs opacity-50 uppercase">Instructions</p>
                <p className="text-lg font-bold leading-tight uppercase">{feedback}</p>
              </div>
              
              <div className="border-l-4 border-white/20 pl-4 py-1 mt-auto">
                <p className="text-[10px] uppercase opacity-40 font-bold tracking-[0.1em] mb-2">System requirements</p>
                <div className="text-xs text-white/50 space-y-1">
                  <p>• Stand 2-3 meters from the camera.</p>
                  <p>• Ensure full body is visible.</p>
                  <p>• All processing runs locally.</p>
                </div>
              </div>
            </div>

            <div className="mt-auto pt-6 border-t border-white/5">
              <div className="flex justify-between items-center text-[10px] font-mono opacity-80 mb-4 whitespace-pre-wrap">
                <span className="text-[#E0FF00]">DEBUG:</span> {debugLog}
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[10px] font-mono opacity-40 uppercase">Model Specification</span>
                <span className="text-[10px] font-mono">YOLOv8n-pose</span>
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-[10px] font-mono opacity-40 uppercase">Execution Protocol</span>
                <span className="text-[10px] font-mono whitespace-nowrap text-right">ONNX WASM Runtime</span>
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-[10px] font-mono opacity-40 uppercase">Active Exercise</span>
                <span className="text-[10px] font-mono whitespace-nowrap text-right uppercase">{selectedExercise.name}</span>
              </div>
            </div>
          </div>
        </div>
      </main>


      {/* Click-away overlay to close exercise menu */}
      {showExerciseMenu && (
        <div 
          className="fixed inset-0 z-40" 
          onClick={() => setShowExerciseMenu(false)} 
        />
      )}
    </div>
  );
}
