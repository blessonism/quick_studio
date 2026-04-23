import { ImageGenerator } from '@/components/image-generator'

export default function Home() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-background">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: `
            radial-gradient(circle at top, rgba(255, 205, 125, 0.22), transparent 24%),
            radial-gradient(circle at 85% 12%, rgba(127, 145, 255, 0.18), transparent 24%),
            linear-gradient(to right, rgba(231, 229, 228, 0.7) 1px, transparent 1px),
            linear-gradient(to bottom, rgba(231, 229, 228, 0.7) 1px, transparent 1px)
          `,
          backgroundSize: 'auto, auto, 22px 22px, 22px 22px',
          maskImage:
            'radial-gradient(ellipse 78% 62% at 50% 0%, #000 58%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 78% 62% at 50% 0%, #000 58%, transparent 100%)',
        }}
      />

      <div className="relative z-10 mx-auto flex w-full max-w-[1320px] flex-1 px-2 py-3 sm:px-4 md:px-6 md:py-5">
        <div className="flex min-h-[620px] w-full flex-1 overflow-hidden rounded-[28px] border border-border/80 bg-card/95 shadow-[0_30px_90px_rgba(17,17,17,0.12)] backdrop-blur sm:min-h-[720px] xl:h-[820px]">
          <ImageGenerator />
        </div>
      </div>
    </div>
  )
}
