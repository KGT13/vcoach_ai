# Virtual AI Coach

A privacy-first, fully local AI exercise tracking application. It runs YOLOv8n-pose directly in your browser using ONNX Runtime WebAssembly, meaning no video data ever leaves your device.

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev`
3. Stand in front of your camera and start exercising!

## Features
- Client-side only (Privacy preserving)
- Auto-counting for Squats, Push-Ups, Bicep Curls, Lunges, Overhead Press, Crunches, and Leg Raises.
- Uses quantified INT8 YOLOv8n-pose for optimal WebAssembly performance.
