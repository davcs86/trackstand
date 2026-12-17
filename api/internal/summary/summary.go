// Package summary computes a finished ride's figures from its samples. The TypeScript summary in the phone's
// ride module must give the same numbers; testdata/rides/*.json pins both.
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

	elapsedMs := samples[len(samples)-1].TMs - samples[0].TMs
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
