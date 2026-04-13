import { motion } from "motion/react";

type VisualizerState = "idle" | "listening" | "processing" | "speaking";

interface VisualizerProps {
  state: VisualizerState;
}

export default function Visualizer({ state }: VisualizerProps) {

  const getOrbAnimation = () => {
    if (state === "speaking") {
      return {
        scale: [1, 1.15, 0.95, 1.1, 1],
        transition: { duration: 0.6, repeat: Infinity, ease: "easeInOut" }
      };
    }
    if (state === "listening") {
      return {
        scale: [1, 1.08, 0.96, 1.04, 1],
        transition: { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
      };
    }
    if (state === "processing") {
      return {
        scale: [0.95, 1.05, 0.95],
        rotate: [0, 180, 360],
        transition: { duration: 2, repeat: Infinity, ease: "linear" }
      };
    }
    return {
      scale: [1, 1.03, 1],
      transition: { duration: 3, repeat: Infinity, ease: "easeInOut" }
    };
  };

  const getGlowColor = () => {
    switch (state) {
      case "listening": return { primary: "#8b5cf6", secondary: "#a78bfa", name: "Listening..." };
      case "processing": return { primary: "#38bdf8", secondary: "#7dd3fc", name: "Thinking..." };
      case "speaking": return { primary: "#14b8a6", secondary: "#2dd4bf", name: "Speaking..." };
      default: return { primary: "#0d9488", secondary: "#14b8a6", name: "Ready" };
    }
  };

  const glow = getGlowColor();

  return (
    <div className="flex flex-col items-center justify-center gap-8">
      {/* Orb Container */}
      <div className="relative w-48 h-48 md:w-56 md:h-56">
        
        {/* Outer Pulse Ring 1 */}
        <motion.div
          animate={{
            scale: [1, 1.4, 1],
            opacity: [0.15, 0, 0.15],
          }}
          transition={{ duration: 2, repeat: Infinity, ease: "easeOut" }}
          className="absolute inset-0 rounded-full"
          style={{ background: `radial-gradient(circle, ${glow.primary}40, transparent 70%)` }}
        />

        {/* Outer Pulse Ring 2 */}
        <motion.div
          animate={{
            scale: [1, 1.6, 1],
            opacity: [0.1, 0, 0.1],
          }}
          transition={{ duration: 2.5, repeat: Infinity, ease: "easeOut", delay: 0.5 }}
          className="absolute inset-0 rounded-full"
          style={{ background: `radial-gradient(circle, ${glow.primary}30, transparent 70%)` }}
        />

        {/* Glow Background */}
        <motion.div
          animate={getOrbAnimation()}
          className="absolute inset-4 rounded-full blur-xl"
          style={{ background: `radial-gradient(circle, ${glow.primary}60, ${glow.secondary}20, transparent)` }}
        />

        {/* Main Orb */}
        <motion.div
          animate={getOrbAnimation()}
          className="absolute inset-6 rounded-full overflow-hidden"
          style={{
            background: `radial-gradient(circle at 35% 35%, ${glow.secondary}90, ${glow.primary}80, ${glow.primary}40)`,
            boxShadow: `0 0 60px ${glow.primary}80, inset 0 0 40px ${glow.primary}40`,
          }}
        >
          {/* Inner Shine */}
          <div 
            className="absolute top-3 left-4 w-[40%] h-[30%] rounded-full opacity-40 blur-sm"
            style={{ background: `linear-gradient(135deg, white, transparent)` }}
          />
          
          {/* Audio Waves inside orb */}
          {(state === "listening" || state === "speaking") && (
            <div className="absolute inset-0 flex items-center justify-center gap-[3px]">
              {[...Array(7)].map((_, i) => (
                <motion.div
                  key={i}
                  animate={{
                    height: state === "speaking" 
                      ? [8, 28 + Math.random() * 30, 8] 
                      : [6, 14 + Math.random() * 16, 6],
                  }}
                  transition={{
                    duration: state === "speaking" ? 0.3 + Math.random() * 0.2 : 0.6 + Math.random() * 0.3,
                    repeat: Infinity,
                    delay: i * 0.05,
                    ease: "easeInOut",
                  }}
                  className="w-[3px] rounded-full bg-white/70"
                />
              ))}
            </div>
          )}

          {/* Processing spinner */}
          {state === "processing" && (
            <div className="absolute inset-0 flex items-center justify-center">
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                className="w-10 h-10 border-2 border-white/20 border-t-white/80 rounded-full"
              />
            </div>
          )}
        </motion.div>

        {/* Rotating Ring */}
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
          className="absolute inset-2 rounded-full border border-dashed opacity-20"
          style={{ borderColor: glow.primary }}
        />
      </div>

      {/* Name */}
      <div className="text-center">
        <h2 className="text-3xl font-semibold text-white tracking-wide mb-1">SEA</h2>
        <p className="text-sm text-gray-400">Your AI Assistant</p>
      </div>

      {/* Status */}
      <motion.div
        key={state}
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex items-center gap-2 px-4 py-2 rounded-full border"
        style={{ 
          borderColor: `${glow.primary}40`,
          backgroundColor: `${glow.primary}15`,
        }}
      >
        <div 
          className="w-2 h-2 rounded-full animate-pulse"
          style={{ backgroundColor: glow.primary }}
        />
        <span className="text-sm font-medium" style={{ color: glow.secondary }}>
          {glow.name}
        </span>
      </motion.div>
    </div>
  );
}
