import { useCallback } from "react";
import { CanvasStrip, fillRoundedRect } from "./CanvasStrip";
import {
  getBarGeometry,
  getBarSlot,
  healthBarInteractionModel,
} from "./nodeCardShared";

export interface HealthCanvasBarSlot {
  heightFraction: number;
  alpha: number;
  tone: string;
}

/**
 * 延迟柱（LatencyBars）与丢包柱（QualityBars）共用的 canvas 柱条渲染层。
 */
export function HealthCanvasBars({
  bars,
  redrawKey,
  height = 16,
  onHoverIndex,
}: {
  bars: readonly HealthCanvasBarSlot[];
  redrawKey?: string;
  height?: number;
  onHoverIndex?: (index: number | null) => void;
}) {
  const getHoverIndex = useCallback(
    (offsetX: number, width: number) => getBarSlot(offsetX, width, bars.length),
    [bars],
  );

  const draw = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      canvasHeight: number,
      interaction: { hoverIndex: number | null; hoverProgress: number },
    ) => {
      const { gap, barWidth } = getBarGeometry(width, bars.length);

      bars.forEach(({ heightFraction, alpha, tone }, index) => {
        const visual = healthBarInteractionModel(
          { active: true, heightFraction, color: tone, alpha },
          interaction.hoverIndex === index,
          interaction.hoverProgress,
        );
        const barHeight = canvasHeight * visual.heightFraction;
        const x = index * (barWidth + gap);
        const y = canvasHeight - barHeight;

        ctx.globalAlpha = visual.alpha;
        ctx.fillStyle = tone;
        fillRoundedRect(ctx, x, y, barWidth, barHeight, 2);
      });

      ctx.globalAlpha = 1;
    },
    [bars],
  );

  return (
    <CanvasStrip
      className="health-bar-row"
      height={height}
      redrawKey={redrawKey}
      getHoverIndex={getHoverIndex}
      onHoverIndex={onHoverIndex}
      draw={draw}
    />
  );
}
