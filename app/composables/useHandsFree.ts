// True while a page is busy without being touched: Listen reading out loud, or
// the grid following the phone. The site is not idle then (see IdleFire).
export const useHandsFree = () => useState('hands-free', () => false)
