// Package summary computes a finished ride's figures from its samples. The TypeScript mirror must copy every
// decision below; testdata/rides/*.json pins both implementations.
//
//   - float32 fields (speed, alt) are compared and summed as float32 values widened to float64; the mirror applies
//     Math.fround to them before any comparison or sum. The threshold is 1/3.6 m/s as a float64.
//   - moving: a sample with speed is moving when speed >= 1 km/h. When NO sample of the ride carries speed (per
//     ride, not per sample), a sample is moving when cadence > 0 or power > 0. In a ride that has a speed source, a
//     sample without speed is never moving, even with cadence.
//   - elapsed_s = round-half-up((last t_ms - first t_ms + 1000) / 1000): each sample covers its own second, so
//     moving_s <= elapsed_s. Pauses are inside elapsed and not in moving_s.
//   - distance_m is the distance of the last sample that carries one (not necessarily the final sample).
//   - avg_speed is the mean over moving samples carrying speed; avg_hr/cadence/power are means over moving samples
//     carrying the metric (a 0 counts), rounded half up (floor(x + 0.5)) to an integer. max_* are over all samples
//     carrying the metric. avg_speed and energy_kj are stored as float32.
//   - zone time (1 s per sample) and energy (sum of power in W x 1 s / 1000) run over ALL samples carrying hr or
//     power, moving or not. A zone is the highest floor <= hr; hr below the first floor counts in no zone.
//   - ascent: the altitudes of the samples that carry alt, in order, smoothed by a centred 5-sample median whose
//     window is clipped at both ends (3 values at the first and last sample, 4 at the second and second-to-last,
//     else 5). For an even window the median is the UPPER middle value, sorted[len/2]. A reference starts at the first
//     smoothed value; a value >= 3 m above it adds the difference and becomes the reference; a value >= 3 m below it
//     only becomes the reference.
//   - has_* flags are true when any sample carries the field (0 counts); has_ascent when any sample carries alt.
package summary

import (
	"math"
	"sort"

	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

const (
	movingSpeed  = 1.0 / 3.6 // m/s, 1 km/h
	ascentHyst   = 3.0       // metres a rise must clear before it counts
	medianRadius = 2         // 5-sample median
	zoneCount    = 5
	msPerSecond  = 1000
)

// Compute returns the summary of samples recorded under settings.
func Compute(samples []*trackstandv1.Sample, settings *trackstandv1.RideSettings) *trackstandv1.RideSummary {
	out := &trackstandv1.RideSummary{ZoneS: make([]uint32, zoneCount)}
	if len(samples) == 0 {
		return out
	}
	floors := settings.GetZoneFloors()

	speedSource := false
	for _, s := range samples {
		if s.Speed != nil {
			speedSource = true
			break
		}
	}
	moving := func(s *trackstandv1.Sample) bool {
		if s.Speed != nil {
			return float64(*s.Speed) >= movingSpeed
		}
		return !speedSource && (s.GetCadence() > 0 || s.GetPower() > 0)
	}

	var speed, hr, cad, pow mean
	var alts []float64
	var powerSum uint64
	for _, s := range samples {
		if s.Distance != nil {
			out.HasDistance, out.DistanceM = true, *s.Distance
		}
		if s.Alt != nil {
			alts = append(alts, float64(*s.Alt))
		}
		if s.Speed != nil {
			out.MaxSpeed = max(out.MaxSpeed, *s.Speed)
		}
		if s.Hr != nil {
			out.HasHr = true
			out.MaxHr = max(out.MaxHr, *s.Hr)
			if z := zone(floors, *s.Hr); z >= 0 {
				out.ZoneS[z]++
			}
		}
		if s.Cadence != nil {
			out.HasCadence = true
			out.MaxCadence = max(out.MaxCadence, *s.Cadence)
		}
		if s.Power != nil {
			out.HasPower = true
			out.MaxPower = max(out.MaxPower, *s.Power)
			powerSum += uint64(*s.Power)
		}
		if !moving(s) {
			continue
		}
		out.MovingS++
		if s.Speed != nil {
			speed.add(float64(*s.Speed))
		}
		if s.Hr != nil {
			hr.add(float64(*s.Hr))
		}
		if s.Cadence != nil {
			cad.add(float64(*s.Cadence))
		}
		if s.Power != nil {
			pow.add(float64(*s.Power))
		}
	}

	elapsedMs := samples[len(samples)-1].TMs - samples[0].TMs + msPerSecond
	out.ElapsedS = (elapsedMs + msPerSecond/2) / msPerSecond
	out.AvgSpeed = float32(speed.value())
	out.AvgHr, out.AvgCadence, out.AvgPower = hr.rounded(), cad.rounded(), pow.rounded()
	out.EnergyKj = float32(float64(powerSum) / 1000)
	out.HasAscent = len(alts) > 0
	out.AscentM = float32(ascent(alts))
	return out
}

type mean struct {
	sum float64
	n   int
}

func (m *mean) add(v float64) { m.sum += v; m.n++ }

func (m *mean) value() float64 {
	if m.n == 0 {
		return 0
	}
	return m.sum / float64(m.n)
}

func (m *mean) rounded() uint32 { return uint32(math.Floor(m.value() + 0.5)) }

// zone is the index of the highest floor at or below hr, or -1 below the first floor.
func zone(floors []uint32, hr uint32) int {
	z := -1
	for i, f := range floors {
		if i < zoneCount && f <= hr {
			z = i
		}
	}
	return z
}

// ascent is the total rise of the 5-sample-median-smoothed altitude, counted only once a rise clears the
// hysteresis from the last reference level; a fall of the same size lowers the reference without counting.
func ascent(alts []float64) float64 {
	if len(alts) == 0 {
		return 0
	}
	smooth := make([]float64, len(alts))
	for i := range alts {
		w := append([]float64(nil), alts[max(0, i-medianRadius):min(len(alts), i+medianRadius+1)]...)
		sort.Float64s(w)
		smooth[i] = w[len(w)/2]
	}
	ref, total := smooth[0], 0.0
	for _, v := range smooth[1:] {
		switch {
		case v-ref >= ascentHyst:
			total += v - ref
			ref = v
		case ref-v >= ascentHyst:
			ref = v
		}
	}
	return total
}
