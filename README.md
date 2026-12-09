# Courtroom

A QuizAI "case room": argue a fictional case before an AI judge and defense lawyer, staged in a live three.js courtroom built from a Blender model. Debate and trial modes, evidence, objections ruled with Federal Rules of Evidence text, and replay.

Cases are generated with Claude; everything else (judge, defense, objections) runs on a local Ollama model. Optional ElevenLabs voices for the judge and defense lawyer.

## Run

```
npm install
cp .env.local.example .env.local   # add keys; never commit .env.local
npm run dev
```

The 3D scene lives in `components/CourtroomScene.tsx`; models are in `public/scenes/` (`courtroom.glb`, rigged `lawyer.glb`).
