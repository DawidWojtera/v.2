# Plan APol · v.2

Studencki plan zajęć Akademii Policji w Szczytnie. Niezależna aplikacja PWA.
W razie rozbieżności sprawdź oficjalny plan w Wirtualnej Uczelni.

[Otwórz plan](https://dawidwojtera.github.io/v.2/) · [Instalacja na telefonie i komputerze](https://dawidwojtera.github.io/v.2/#instalacja) · [Instrukcja PDF](./Plan_APol_student.pdf)

## Jak korzystać

1. Kliknij nazwę kierunku. Wybierz tryb, poziom, kierunek, rocznik i grupy.
2. Sprawdź widok dnia, zjazdów lub tygodni i zajęcia online.
3. Zainstaluj aplikację z menu przeglądarki. Po pierwszym pobraniu plan jest dostępny również bez sieci.

## Wydanie v2.1.1

Nowy interfejs, dwa motywy, plan dnia, zajęcia KNO, zjazdy, kontakty, kalendarz ICS,
drukowanie i udostępnianie linku do grupy. Wersja 2 działa niezależnie od poprzedniego adresu.

Repozytorium zawiera wyłącznie publiczną aplikację, konfigurację grup i wyniki synchronizacji.
Home Assistant co 30 minut odczytuje `kierunki.json` z gałęzi `main` i pobiera bieżące plany z WU.
Starsze grupy bez zajęć sprawdza partiami. Otwarta aplikacja sprawdza aktualizacje w GitHub Pages
co 30 minut. Przycisk odświeżania pobiera ostatnio opublikowane dane.
Publikuje zmienione dane w jednym commicie. Czas zmiany planu nie jest czasem ostatniej kontroli WU.
Nie edytuj ręcznie plików w `data/`. Nowe nabory dodane przez uczelnię wymagają aktualizacji `kierunki.json`.

Projekt na podstawie [plan-zajec](https://github.com/DawidWojtera/plan-zajec).
Licencje zasobów znajdują się w [assets](./assets/).
