// SPDX-License-Identifier: MIT
// Copyright (c) 2026 NyxYujin
// Vertical displacements in rest radii, time in seconds. Each pair of
// springs and dashpots transfers equal and opposite forces. The support
// and membrane also connect to the stationary frame.
const Layers=(()=>{
  // Relative slider settings for graphics experiments, not measured tissue.
  const keys=['elasticity','tension','density','viscosity','support','damping']
  const presets={
    balanced:[55,45,55,40,45,35],
    soft:[22,28,65,24,40,24],
    firm:[35,70,75,20,80,60],
    heavy:[38,36,95,58,34,38],
    jelly:[30,20,40,8,26,10]
  }
  function coefficients(k,settings,quiet){
    const {elasticity,tension,density,viscosity,support,damping}=settings
    const frequency=Math.sqrt(k)
    const coreMass=.25+.55*density
    return {
      coreMass, mass:.5+coreMass,
      membrane:k*(.14+.68*tension),
      outer:k*(.58+2.6*elasticity),
      inner:k*1.65,
      anchor:k*(.32+1.85*support),
      drag:frequency*(.045+.58*viscosity+(quiet ? .5 : 0)),
      structural:frequency*(.08+.6*damping+(quiet ? .55 : 0)),
      quiet
    }
  }

  function advance(b,c,dt,load,pressing,damping){
    // Resolve the fastest internal damping mode at high stiffness.
    substep(b,c,dt/2,load,pressing,damping)
    substep(b,c,dt/2,load,pressing,damping)
  }
  function substep(b,c,dt,load,pressing,damping){
    const a=c.outer*(b.y-b.core)+c.drag*(b.vy-b.coreV)
    const z=c.inner*(b.core-b.baseY)+c.drag*(b.coreV-b.baseV)
    const decay=(pressing || c.quiet) ? 2*Math.sqrt(c.anchor) : damping*.54
    b.vy-=dt*((load+c.membrane*b.y+a)/.3+decay*b.vy)
    b.coreV+=dt*((a-z)/c.coreMass-decay*b.coreV)
    b.baseV+=dt*((z-c.anchor*b.baseY-c.structural*b.baseV)/.2-decay*b.baseV)
    b.core+=dt*b.coreV
    b.baseY+=dt*b.baseV
    b.y+=dt*b.vy
  }
  return {keys,presets,coefficients,advance}
})()
export default Layers
