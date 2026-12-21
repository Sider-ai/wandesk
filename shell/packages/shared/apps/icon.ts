export function iconRequest(subject: string, mood: string) {
  return {
    prompt: [
      "A tactile 3D macOS/iOS App Store app icon artwork viewed straight on, rendered as a full-bleed 100% opaque square (the OS will apply a 22% rounded-square squircle mask at display time).",
      subject.trim(),
      mood.trim(),
      "SAFE ZONE & BLEED: The outer 12% perimeter and all four 90-degree corners are pure bleed — extend the outer background/casing material smoothly all the way to the square edges and corners with NO frame hugging the square edge and NO screws, rivets, or details near the four outer corners. Keep all focal objects, recessed panels, inner borders, and small details comfortably inset inside the central 78% rounded-square safe area so the OS 22% squircle mask never clips them.",
      "Charming toylike quality, crisp clean edges, soft studio top-left lighting, chunky physical materials and recessed tactile depth with soft contact shadows inside the surface. The surface itself IS the physical object, not a flat symbol floating on a plain gradient.",
      "Keep the main motif centered and unmistakable at small desktop sizes. Strictly full-bleed opaque square: no drawn rounded corners, no outer tile, no margin, no padding, no transparency, no outer drop shadow, no text, no letters, no numbers, no watermark.",
    ].join("\n\n"),
    size: "1024x1024",
    background: "opaque",
  } as const;
}
