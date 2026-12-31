import React from "react";
import * as Sentry from "@sentry/react";
import type { DateValue } from "@internationalized/date";
import { addToast } from "@/providers/toast";
import type { TournamentWeather } from "@/types/tournament";

/** Looks up the weather on the tournament date. */
export function useFetchWeather(
  date: DateValue | null,
  setWeather: (weather: TournamentWeather) => void,
) {
  const [fetchingWeather, setFetchingWeather] = React.useState(false);

  const handleFetchWeather = async () => {
    if (!date) {
      addToast({
        title: "Date Required",
        description: "Please set a tournament date before fetching weather",
        color: "warning",
      });
      return;
    }

    setFetchingWeather(true);
    try {
      const { fetchHistoricalWeather } = await import("@/utils/weather");
      const tournamentDate = new Date(date.toString());
      const weatherData = await fetchHistoricalWeather(tournamentDate);

      if (weatherData) {
        setWeather(weatherData);
        addToast({
          title: "Weather Fetched",
          description: `${weatherData.condition}, ${weatherData.temperature}°F`,
          color: "success",
        });
      } else {
        addToast({
          title: "No Weather Data",
          description: "Could not fetch weather for this date",
          color: "warning",
        });
      }
    } catch (error) {
      Sentry.captureException(error);
      addToast({
        title: "Error",
        description: "Failed to fetch weather data",
        color: "danger",
      });
    } finally {
      setFetchingWeather(false);
    }
  };

  return { fetchingWeather, handleFetchWeather };
}
