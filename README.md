# Plan APol · v.2

Studencki plan zajęć Akademii Policji w Szczytnie. Niezależna aplikacja PWA.
W razie rozbieżności sprawdź oficjalny plan w Wirtualnej Uczelni.

[Otwórz plan](https://dawidwojtera.github.io/v.2/) · [Instalacja na telefonie i komputerze](https://dawidwojtera.github.io/v.2/#instalacja) · [Instrukcja PDF](./Plan_APol_student.pdf)

## Jak korzystać

1. Wybierz kierunek, rok, grupę dziekańską i językową.
2. Przejdź do widoku dnia, zjazdów lub zajęć online.
3. Zainstaluj aplikację z menu przeglądarki. Po pierwszym pobraniu plan jest dostępny również bez sieci.

## Wydanie v2.0.0

Nowy interfejs, dwa motywy, plan dnia, zajęcia KNO, zjazdy, kontakty, kalendarz ICS,
drukowanie i udostępnianie linku do grupy. Wersja 2 działa niezależnie od poprzedniego adresu.

Repozytorium zawiera wyłącznie publiczną aplikację, konfigurację grup i wyniki synchronizacji.
Home Assistant odczytuje `kierunki.json` z gałęzi `main` co 10 minut.
Publikuje zmienione dane w jednym commicie. Czas zmiany planu nie jest czasem ostatniej kontroli WU.
Nie edytuj ręcznie plików w `data/`. Do pierwszej udanej synchronizacji widoczna jest oznaczona kopia z 23 grudnia 2026 r.

Projekt na podstawie [plan-zajec](https://github.com/DawidWojtera/plan-zajec).
Licencje zasobów znajdują się w [assets](./assets/).
