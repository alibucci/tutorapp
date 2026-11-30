import React from "react";
import { Composition } from "remotion";
import { PocScenes6to8 } from "./Poc";
import { coreFrames, HowToCore } from "./howto/core";
import { DEMO_FRAMES, DemoFilm } from "./demo/film";
import { AddonFilm, addonFrames, ADDONS, AllAddons, allAddonsFrames } from "./howto/addons";

export const Root: React.FC = () => (
  <>
    <Composition id="PocScenes6to8" component={PocScenes6to8} durationInFrames={36 * 30} fps={30} width={1920} height={1080} />
    <Composition id="DemoFilm" component={DemoFilm} durationInFrames={DEMO_FRAMES} fps={30} width={1920} height={1080} />
    <Composition id="HowToCore" component={HowToCore} durationInFrames={coreFrames()} fps={30} width={1920} height={1080} />
    {ADDONS.map((ch) => (
      <Composition key={ch.id} id={`HowTo${ch.id}`} component={AddonFilm} defaultProps={{ id: ch.id }} durationInFrames={addonFrames(ch)} fps={30} width={1920} height={1080} />
    ))}
    <Composition id="HowToAddons" component={AllAddons} durationInFrames={allAddonsFrames()} fps={30} width={1920} height={1080} />
  </>
);
