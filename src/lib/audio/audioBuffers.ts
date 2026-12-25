// Keep decoded audio, not connected nodes. A new player can reuse the same
// buffers after changing instruments, and Explore and takes share the upright.
const buffers = new Map<string, Promise<AudioBuffer>>();

export function readAudio(audio: AudioContext, url: string): Promise<AudioBuffer> {
  let cached = buffers.get(url);
  if (!cached) {
    cached = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load ${url}`);
        return response.arrayBuffer();
      })
      .then((bytes) => audio.decodeAudioData(bytes))
      .catch((error) => {
        buffers.delete(url);
        throw error;
      });
    buffers.set(url, cached);
  }
  return cached;
}

export function readUpright(audio: AudioContext, midi: number): Promise<AudioBuffer> {
  return readAudio(audio, `${import.meta.env.BASE_URL}sounds/upright/${midi}.mp3`);
}
