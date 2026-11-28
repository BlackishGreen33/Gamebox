import { Daytona } from "@daytona/sdk";

let daytona: Daytona["v0"] | undefined;

export function getDaytona() {
  if (!process.env.DAYTONA_API_KEY) {
    throw new Error("DAYTONA_API_KEY is not set");
  }

  return (daytona ??= new Daytona().v0);
}
