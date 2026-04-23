import { Keypoint } from './yolo';

export type ExerciseState = 'up' | 'down' | 'rest';

export interface CoachTracker {
    reps: number;
    state: ExerciseState;
    feedback: string;
    currentAngle?: number;
}

// COCO Keypoint indices
// 0: nose, 1: left_eye, 2: right_eye, 3: left_ear, 4: right_ear
// 5: left_shoulder, 6: right_shoulder, 7: left_elbow, 8: right_elbow
// 9: left_wrist, 10: right_wrist, 11: left_hip, 12: right_hip
// 13: left_knee, 14: right_knee, 15: left_ankle, 16: right_ankle

export interface ExerciseConfig {
    id: string;
    name: string;
    emoji: string;
    description: string;
    // Keypoint triplets [A, B (vertex), C] for angle calculation
    leftJoints: [number, number, number];
    rightJoints: [number, number, number];
    // Angle thresholds
    upAngle: number;       // angle ABOVE which = "up" position
    downAngle: number;     // angle BELOW which = "down" position
    // Coaching feedback messages
    visibilityError: string;
    goDownFeedback: string;
    holdFeedback: string;
    intermediateFeedback: string;
    repFeedback: string;
    goalLabel: string;
}

export const EXERCISES: ExerciseConfig[] = [
    {
        id: 'squats',
        name: 'Squats',
        emoji: '🦵',
        description: 'Hip-Knee-Ankle angle tracking',
        leftJoints: [11, 13, 15],   // left_hip → left_knee → left_ankle
        rightJoints: [12, 14, 16],  // right_hip → right_knee → right_ankle
        upAngle: 150,
        downAngle: 120,
        visibilityError: "I can't see your legs completely!",
        goDownFeedback: 'GO DOWN!',
        holdFeedback: 'HOLD... NOW UP!',
        intermediateFeedback: 'LOWER...',
        repFeedback: 'GOOD REP!',
        goalLabel: 'CONTINUOUS SQUATS',
    },
    {
        id: 'pushups',
        name: 'Push-Ups',
        emoji: '💪',
        description: 'Shoulder-Elbow-Wrist angle tracking',
        leftJoints: [5, 7, 9],     // left_shoulder → left_elbow → left_wrist
        rightJoints: [6, 8, 10],   // right_shoulder → right_elbow → right_wrist
        upAngle: 155,
        downAngle: 90,
        visibilityError: "I can't see your arms completely!",
        goDownFeedback: 'GO DOWN!',
        holdFeedback: 'PUSH UP NOW!',
        intermediateFeedback: 'LOWER...',
        repFeedback: 'SOLID REP!',
        goalLabel: 'CONTINUOUS PUSH-UPS',
    },
    {
        id: 'bicep_curls',
        name: 'Bicep Curls',
        emoji: '💪',
        description: 'Elbow flexion angle tracking',
        leftJoints: [5, 7, 9],     // left_shoulder → left_elbow → left_wrist
        rightJoints: [6, 8, 10],   // right_shoulder → right_elbow → right_wrist
        upAngle: 150,
        downAngle: 50,
        visibilityError: "I can't see your arms completely!",
        goDownFeedback: 'CURL UP!',
        holdFeedback: 'SQUEEZE! NOW DOWN!',
        intermediateFeedback: 'KEEP CURLING...',
        repFeedback: 'NICE CURL!',
        goalLabel: 'CONTINUOUS BICEP CURLS',
    },
    {
        id: 'lunges',
        name: 'Lunges',
        emoji: '🏃',
        description: 'Front knee angle tracking',
        leftJoints: [11, 13, 15],   // left_hip → left_knee → left_ankle
        rightJoints: [12, 14, 16],  // right_hip → right_knee → right_ankle
        upAngle: 155,
        downAngle: 100,
        visibilityError: "I can't see your legs completely!",
        goDownFeedback: 'STEP & DROP!',
        holdFeedback: 'DEEP LUNGE! NOW UP!',
        intermediateFeedback: 'GO DEEPER...',
        repFeedback: 'GREAT LUNGE!',
        goalLabel: 'CONTINUOUS LUNGES',
    },
    {
        id: 'overhead_press',
        name: 'Overhead Press',
        emoji: '🏋️',
        description: 'Shoulder raise angle tracking',
        leftJoints: [11, 5, 7],    // left_hip → left_shoulder → left_elbow
        rightJoints: [12, 6, 8],   // right_hip → right_shoulder → right_elbow
        upAngle: 160,
        downAngle: 90,
        visibilityError: "I can't see your upper body!",
        goDownFeedback: 'PRESS UP!',
        holdFeedback: 'LOCKOUT! NOW DOWN!',
        intermediateFeedback: 'PUSH HIGHER...',
        repFeedback: 'SOLID PRESS!',
        goalLabel: 'CONTINUOUS OVERHEAD PRESS',
    },
    {
        id: 'crunches',
        name: 'Crunches',
        emoji: '🔥',
        description: 'Shoulder-Hip-Knee angle tracking',
        leftJoints: [5, 11, 13],   // left_shoulder → left_hip → left_knee
        rightJoints: [6, 12, 14],  // right_shoulder → right_hip → right_knee
        upAngle: 130, // Lying back on the floor
        downAngle: 80, // Crunched up
        visibilityError: "I can't see your torso and legs!",
        goDownFeedback: 'CRUNCH UP!',
        holdFeedback: 'HOLD... NOW BACK!',
        intermediateFeedback: 'KEEP CRUNCHING...',
        repFeedback: 'GOOD CRUNCH!',
        goalLabel: 'CONTINUOUS CRUNCHES',
    },
    {
        id: 'leg_raises',
        name: 'Leg Raises',
        emoji: '🦵',
        description: 'Shoulder-Hip-Ankle angle tracking',
        leftJoints: [5, 11, 15],   // left_shoulder → left_hip → left_ankle
        rightJoints: [6, 12, 16],  // right_shoulder → right_hip → right_ankle
        upAngle: 150, // Legs flat on the floor (~180 deg)
        downAngle: 110, // Legs raised in the air (~90 deg)
        visibilityError: "I can't see your full body!",
        goDownFeedback: 'RAISE LEGS!',
        holdFeedback: 'HOLD... NOW LOWER!',
        intermediateFeedback: 'KEEP RAISING...',
        repFeedback: 'SOLID RAISE!',
        goalLabel: 'CONTINUOUS LEG RAISES',
    },
];

// Calculate angle between three points (a, b, c) where b is the vertex
function calculateAngle(a: Keypoint, b: Keypoint, c: Keypoint): number {
    const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
    let angle = Math.abs((radians * 180.0) / Math.PI);
    if (angle > 180.0) {
        angle = 360 - angle;
    }
    return angle;
}

export class ExerciseCoach {
    public tracker: CoachTracker = {
        reps: 0,
        state: 'rest',
        feedback: 'Ready! Stand in frame.'
    };

    private config: ExerciseConfig;

    constructor(config: ExerciseConfig) {
        this.config = config;
    }

    /** Switch to a different exercise, resetting reps & state */
    setExercise(config: ExerciseConfig) {
        this.config = config;
        this.tracker.reps = 0;
        this.tracker.state = 'rest';
        this.tracker.currentAngle = undefined;
        this.tracker.feedback = 'Ready! Stand in frame.';
    }

    update(keypoints: Keypoint[]) {
        const cfg = this.config;
        const [lA, lB, lC] = cfg.leftJoints;
        const [rA, rB, rC] = cfg.rightJoints;

        const leftA = keypoints[lA], leftB = keypoints[lB], leftC = keypoints[lC];
        const rightA = keypoints[rA], rightB = keypoints[rB], rightC = keypoints[rC];

        const threshold = 0.2;
        const leftVisible = leftA?.score > threshold && leftB?.score > threshold && leftC?.score > threshold;
        const rightVisible = rightA?.score > threshold && rightB?.score > threshold && rightC?.score > threshold;

        if (!leftVisible && !rightVisible) {
            this.tracker.feedback = cfg.visibilityError;
            return this.tracker;
        }

        let angle = 0;

        if (leftVisible && rightVisible) {
            // Average both sides for more stable tracking
            angle = (calculateAngle(leftA, leftB, leftC) + calculateAngle(rightA, rightB, rightC)) / 2;
        } else if (leftVisible) {
            angle = calculateAngle(leftA, leftB, leftC);
        } else {
            angle = calculateAngle(rightA, rightB, rightC);
        }

        this.tracker.currentAngle = angle;

        if (angle > cfg.upAngle) {
            if (this.tracker.state === 'down') {
                this.tracker.reps += 1;
                this.tracker.feedback = cfg.repFeedback;
            } else {
                this.tracker.feedback = cfg.goDownFeedback;
            }
            this.tracker.state = 'up';
        } else if (angle < cfg.downAngle) {
            this.tracker.state = 'down';
            this.tracker.feedback = cfg.holdFeedback;
        } else {
            if (this.tracker.state === 'up') {
                this.tracker.feedback = cfg.intermediateFeedback;
            }
        }

        return this.tracker;
    }
}
