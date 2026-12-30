/** Lets the hexagon panel ask the map for a picture of itself to print. */
export const mapImage = $state<{ src: string; take: () => Promise<string> }>({ src: '', take: async () => '' });
