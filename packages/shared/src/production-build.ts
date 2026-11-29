// Bun builds a library's development code unless NODE_ENV says production, so React would ship its
// development build, warnings and all.
export const PRODUCTION_DEFINE = { 'process.env.NODE_ENV': '"production"' };

/** A warning only React's development build carries. */
export const REACT_DEVELOPMENT = 'Each child in a list should have a unique';
