// True once the site has been left alone for a while, which sets it on fire
// (see IdleFire).
export const useIdle = () => useState('idle', () => false)
