<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0A1628,100:F5A623&height=220&section=header&text=TransitOps&fontSize=70&fontColor=F5F6F8&fontAlignY=38&desc=Smart%20Transport%20Operations%20Platform&descAlignY=58&descSize=20&animation=fadeIn" width="100%"/>

<img src="https://readme-typing-svg.demolab.com?font=Space+Grotesk&size=22&duration=2500&pause=800&color=F5A623&center=true&vCenter=true&width=650&lines=Fleets+still+run+on+spreadsheets.;We+built+a+live+operations+platform.;Illegal+dispatch+decisions%2C+made+impossible." alt="Typing SVG" />

<br/>

![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=for-the-badge&logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Tailwind](https://img.shields.io/badge/TailwindCSS-Styling-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![JWT](https://img.shields.io/badge/Auth-JWT-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white)

![Status](https://img.shields.io/badge/status-active%20deployment-22C55E?style=flat-square)
![Live Demo](https://img.shields.io/badge/demo-tran--sit--ops.vercel.app-2563EB?style=flat-square&logo=vercel)
![License](https://img.shields.io/badge/license-MIT-8B93A7?style=flat-square)
![Team](https://img.shields.io/badge/team-2%20developers-3B82F6?style=flat-square)

</div>

---

## What is TransitOps?

Logistics companies still run their fleets on **spreadsheets and paper logbooks** — leading to double-booked vehicles, drivers dispatched with expired licenses, trucks sent out while due for service, and zero visibility into what any single vehicle actually costs to run.

**TransitOps** is a centralized operations platform that digitizes the full lifecycle of a fleet — vehicle registry, driver management, trip dispatch, maintenance, and fuel/expense tracking — while **making illegal or unsafe dispatch decisions physically impossible** at the database level, not just discouraged in the UI.

<div align="center">
<img src="https://img.shields.io/badge/-No%20more%20double--bookings-1C2333?style=flat-square" />
<img src="https://img.shields.io/badge/-No%20more%20expired--license%20dispatch-1C2333?style=flat-square" />
<img src="https://img.shields.io/badge/-No%20more%20invisible%20maintenance%20status-1C2333?style=flat-square" />
</div>

---

## Table of Contents

- [Who it's for](#who-its-for)
- [Core Features](#core-features)
- [Screenshots](#screenshots)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Business Rules Engine](#business-rules-engine)
- [Trip Lifecycle](#trip-lifecycle)
- [API Overview](#api-overview)
- [Database Schema](#database-schema)
- [AI / Predictive Layer](#ai--predictive-layer-bonus)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Project Structure](#project-structure)
- [Authors](#authors)

---

## Who it's for

| Role | What they do |
|---|---|
| 🚚 **Fleet Manager** | Owns vehicles, maintenance, lifecycle, full CRUD access |
| 🧭 **Driver** | Creates and works trips, views assigned vehicle |
| 🛡️ **Safety Officer** | Polices license validity and driver safety scores |
| 📊 **Financial Analyst** | Reviews cost, fuel, and profitability reports |

Access is enforced with real **Role-Based Access Control** — server-side, on every protected route, not just hidden UI elements.

---

## Core Features

- 🔐 **Secure Auth + RBAC** — JWT-based, 4 distinct roles, protected routes on both client and server
- 🚐 **Vehicle Registry** — unique registration numbers, live status tracking (`Available` → `On Trip` → `In Shop` → `Retired`)
- 🧑‍✈️ **Driver Management** — license expiry tracking, safety scores, suspension workflow
- 🗺️ **Trip Dispatch Board** — Kanban-style lifecycle: `Draft → Dispatched → Completed → Cancelled`, with live rule enforcement
- 🔧 **Maintenance Workflow** — opening a record automatically pulls a vehicle out of the dispatch pool
- ⛽ **Fuel & Expense Tracking** — automatic operational cost roll-up per vehicle
- 📈 **Dashboard & Reports** — live KPIs, fleet utilization %, fuel efficiency, and vehicle ROI computed from real data

---

## Screenshots

<div align="center">

<p><strong>🌐 Live Application:</strong> <a href="https://tran-sit-ops.vercel.app">https://tran-sit-ops.vercel.app</a></p>

### 🚀 Landing & Role-Based Workspace Selection
![Landing Page](docs/screenshots/landing-page.png)

### 📊 Operations Command Center (Dashboard)
![Dashboard](docs/screenshots/dashboard.png)

### 🗺️ Kanban Trip Dispatch Board
![Trip Dispatch Board](docs/screenshots/trips.png)

### 🚐 Real-Time Vehicle Registry
![Vehicle Registry](docs/screenshots/vehicles.png)

### 🧑‍✈️ Driver Roster & Safety Scores
![Driver Management](docs/screenshots/drivers.png)

</div>

---

## Tech Stack

<div align="center">

| Layer | Choice | Why |
|---|---|---|
| Frontend | React (Vite) + Tailwind CSS | Instant HMR, responsive styling, and fast client-side rendering |
| Routing | React Router v7 | Protected route wrappers enforcing client-side RBAC |
| State | React Context + local state | Lightweight global authentication session without unnecessary overhead |
| Backend | Node.js + Express | Fast, modular REST API architecture with clean middleware pipeline |
| Database | PostgreSQL + Prisma ORM | Strict foreign-key integrity, ACID transactions, and type-safe data modeling |
| Auth | JWT + bcrypt | Secure, stateless authentication with cryptographic password hashing |
| Icons | Lucide React | Tree-shakeable, clean, modern UI icon system |
| Charts | Recharts | Composable SVG chart components for fleet KPIs, fuel trends, and ROI analytics |
| Notifications | react-hot-toast | Real-time feedback for all CRUD operations and state changes |

</div>

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend — React + Vite"]
        UI[Pages & Components]
        Hooks[Custom Hooks]
        Services[API Services / Axios]
    end

    subgraph Server["Backend — Node.js / Express"]
        Routes[Routes]
        Controllers[Controllers]
        BizLogic[Service Layer\nTripService · MaintenanceService · ReportService]
        Middleware[Auth + RBAC Middleware]
    end

    DB[(PostgreSQL)]

    UI --> Hooks --> Services -->|REST + JWT| Middleware --> Routes --> Controllers --> BizLogic --> DB
    BizLogic -->|transaction-safe status sync| DB
```

**Key architectural rule:** every business rule (capacity checks, license validity, double-booking prevention, status transitions) lives in the **service layer**, never in controllers — so rules can't be bypassed from a different code path, and every multi-entity status change (e.g. dispatch flips both Vehicle and Driver) happens inside a **single database transaction**.

---

## Business Rules Engine

TransitOps enforces these rules **server-side**, verified live in the demo by deliberately trying to break them:

- ✅ Vehicle registration number must be **globally unique**
- ✅ `Retired` or `In Shop` vehicles **never appear** in the dispatch pool
- ✅ Drivers with **expired licenses** or `Suspended` status **cannot be assigned** to trips
- ✅ A vehicle or driver already `On Trip` **cannot be double-booked**
- ✅ Cargo weight **must not exceed** the vehicle's maximum load capacity
- ✅ Dispatching a trip **automatically flips** both vehicle and driver to `On Trip`
- ✅ Completing a trip **automatically restores** both to `Available`
- ✅ Cancelling a dispatched trip **restores** vehicle and driver to `Available`
- ✅ Opening a maintenance record **automatically hides** the vehicle from dispatch
- ✅ Closing maintenance **restores availability** — unless the vehicle is `Retired`

---

## Trip Lifecycle

TransitOps enforces a strict state machine for all trips to guarantee that vehicles and drivers cannot be double-booked or dispatched under invalid safety conditions:

```mermaid
stateDiagram-v2
    [*] --> Draft: Create Trip (Origin, Destination, Cargo)
    Draft --> Dispatched: Dispatch Trip\n[Verify Capacity + License + Availability]
    Draft --> Cancelled: Cancel Trip
    Dispatched --> Completed: Complete Trip\n[Log Final Odometer & Fuel Consumed]
    Dispatched --> Cancelled: Cancel Trip\n[Emergency / Route Abort]
    Completed --> [*]
    Cancelled --> [*]

    note right of Dispatched
        Atomic Status Sync:
        • Vehicle status ➔ on_trip
        • Driver status ➔ on_trip
        • Dispatched timestamp logged
    end note

    note right of Completed
        Resource Restoration:
        • Vehicle status ➔ available
        • Driver status ➔ available
        • Vehicle odometer updated
        • Fuel & actual distance logged
    end note
```

### Lifecycle Stage Details

| Stage | Trigger / Action | Validation Guards | System & Database Effects |
|---|---|---|---|
| **Draft** | Trip creation (`POST /api/trips`) | Valid vehicle and driver IDs provided; origin and destination defined | Trip record created with status `draft`. Vehicle and driver remain `available`. |
| **Dispatched** | Dispatch command (`PATCH /api/trips/:id/dispatch`) | • Vehicle `status === 'available'`<br/>• Driver `status === 'available'`<br/>• Driver license not expired (`license_expiry > now`)<br/>• Driver not `suspended`<br/>• `cargo_weight <= vehicle.max_capacity` | Atomic PostgreSQL transaction:<br/>1. Trip status updated to `dispatched`<br/>2. Vehicle flipped to `on_trip`<br/>3. Driver flipped to `on_trip`<br/>4. `dispatched_at` timestamp recorded |
| **Completed** | Trip completion (`PATCH /api/trips/:id/complete`) | Trip must currently be `dispatched`; positive odometer & fuel readings | Atomic PostgreSQL transaction:<br/>1. Trip marked `completed`<br/>2. Vehicle `odometer += actual_distance`<br/>3. Fuel consumed recorded<br/>4. Vehicle & Driver restored to `available`<br/>5. `completed_at` timestamp recorded |
| **Cancelled** | Trip cancellation (`PATCH /api/trips/:id/cancel`) | Trip must be in `draft` or `dispatched` state | Atomic PostgreSQL transaction:<br/>1. Trip status updated to `cancelled`<br/>2. If dispatched, Vehicle & Driver immediately restored to `available` |

---

## API Overview

All routes are prefixed `/api`, protected with `Authorization: Bearer <token>`, and return a consistent shape:

```json
// success
{ "success": true, "data": { } }

// error
{ "success": false, "message": "Van-05 is currently On Trip, held by driver Alex", "code": "VEHICLE_UNAVAILABLE" }
```

<details>
<summary><strong>Expand full route table</strong></summary>

| Method | Route | Access | Purpose |
|---|---|---|---|
| POST | `/auth/signup` | Public | Register a user |
| POST | `/auth/login` | Public | Authenticate, receive JWT |
| GET | `/vehicles` | All roles | List vehicles (filterable) |
| POST | `/vehicles` | Fleet Manager | Register a vehicle |
| GET | `/drivers` | All roles | List drivers |
| PATCH | `/drivers/:id/suspend` | Safety Officer | Suspend a driver |
| POST | `/trips` | Fleet Manager, Driver | Create a trip (validates rules) |
| PATCH | `/trips/:id/dispatch` | Fleet Manager, Driver | Dispatch — status sync |
| PATCH | `/trips/:id/complete` | Fleet Manager, Driver | Complete — status sync |
| PATCH | `/trips/:id/cancel` | Fleet Manager, Driver | Cancel — status sync |
| POST | `/maintenance` | Fleet Manager | Open a maintenance record |
| PATCH | `/maintenance/:id/close` | Fleet Manager | Close a record |
| POST | `/fuel-logs` | Fleet Manager, Driver | Log fuel |
| POST | `/expenses` | Fleet Manager | Log an expense |
| GET | `/dashboard/kpis` | All roles | Live fleet KPIs |
| GET | `/reports/roi` | Financial Analyst | ROI per vehicle |
| GET | `/reports/export` | Fleet Manager, Financial Analyst | CSV export |

</details>

---

## Database Schema

TransitOps uses PostgreSQL managed with Prisma ORM. Strict relational constraints, enums, and foreign keys guarantee that fleet operational data remains clean, consistent, and audit-ready:

```mermaid
erDiagram
    User ||--o| Driver : "linked to"
    Vehicle ||--o{ Trip : "assigned to"
    Driver ||--o{ Trip : "operates"
    Vehicle ||--o{ MaintenanceLog : "incurs"
    Vehicle ||--o{ FuelLog : "logs"
    Vehicle ||--o{ Expense : "records"

    User {
        int id PK
        string name
        string email UK
        string password_hash
        UserRole role
        datetime createdAt
        datetime updatedAt
    }

    Vehicle {
        int id PK
        string reg_number UK
        string name
        string type
        int max_capacity
        int odometer
        decimal acquisition_cost
        VehicleStatus status
        datetime createdAt
        datetime updatedAt
    }

    Driver {
        int id PK
        string name
        string license_number UK
        string license_category
        datetime license_expiry
        string contact
        int safety_score
        DriverStatus status
        int userId FK
        datetime createdAt
        datetime updatedAt
    }

    Trip {
        int id PK
        string source
        string destination
        int vehicle_id FK
        int driver_id FK
        int cargo_weight
        int planned_distance
        int actual_distance
        decimal fuel_consumed
        TripStatus status
        datetime created_at
        datetime dispatched_at
        datetime completed_at
    }

    MaintenanceLog {
        int id PK
        int vehicle_id FK
        string description
        decimal cost
        string priority
        MaintenanceStatus status
        datetime opened_at
        datetime closed_at
        string closing_notes
    }

    FuelLog {
        int id PK
        int vehicle_id FK
        decimal liters
        decimal cost
        datetime date
        datetime createdAt
    }

    Expense {
        int id PK
        int vehicle_id FK
        string type
        decimal amount
        datetime date
        datetime createdAt
    }
```

---

## AI / Predictive Layer (Bonus)

> Not required by the original problem statement — added as a differentiator, and built to **never block the core app**.

- **Predictive Maintenance Score** — a transparent, explainable heuristic (no external ML calls):

  ```
  risk% = clamp(
      (km_since_last_service / 5000) * 50
    + (100 - avg_driver_safety_score) * 0.3
    + (vehicle_age_years * 2),
    0, 100
  )
  ```

- **Fuel Anomaly Detection** — flags any completed trip whose fuel efficiency deviates >25% from that vehicle's own rolling average.

Both endpoints degrade gracefully on zero-history vehicles and are computed on **seeded, static data** for the demo — reliability over live inference, on purpose.

---

## Getting Started

### Prerequisites
- Node.js ≥ 18
- PostgreSQL ≥ 14
- npm

### 1. Clone & install

```bash
git clone https://github.com/<your-org>/transitops.git
cd transitops

cd backend && npm install
cd ../frontend && npm install
```

### 2. Configure environment

Copy the example env files and fill in your values (see [Environment Variables](#environment-variables)):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### 3. Set up the database

```bash
cd backend
npx prisma migrate dev
npx prisma db seed
```

### 4. Run it

```bash
# Terminal 1 — backend
cd backend && npm run dev     # http://localhost:5000

# Terminal 2 — frontend
cd frontend && npm run dev    # http://localhost:5173
```

### 5. Log in

Use a seeded demo account, e.g.:

```
Email:    demo@transitops.com
Password: password123
```

---

## Environment Variables

<details>
<summary><strong>backend/.env</strong></summary>

```env
DATABASE_URL=postgresql://postgres:password@localhost:5432/transitops?schema=public
REDIS_URL=redis://localhost:6379
JWT_SECRET=your_jwt_secret_here
PORT=5000
NODE_ENV=development
FRONTEND_URL=http://localhost:5173
```

</details>

<details>
<summary><strong>frontend/.env</strong></summary>

```env
VITE_API_URL=http://localhost:5000/api
```

</details>

---

## Project Structure

```
CodeVengers-odoo/
├── backend/
│   ├── db/
│   │   └── seed.js              # Seed data for users, vehicles, drivers & trips
│   ├── prisma/
│   │   ├── schema.prisma        # PostgreSQL Prisma schema & models
│   │   └── migrations/          # Database migration history
│   └── src/
│       ├── config/              # Prisma client & environment variables
│       ├── controllers/         # HTTP request handlers & API response dispatch
│       ├── middleware/          # JWT auth, role validation & error handlers
│       ├── routes/              # Express API route definitions
│       ├── services/            # Core business logic & database transactions
│       ├── utils/               # AppError class, formatters & validators
│       └── server.js            # Express application entrypoint
├── frontend/
│   ├── public/                  # Static assets & favicon
│   └── src/
│       ├── assets/              # Branding graphics & vector illustrations
│       ├── components/          # Reusable UI components, Layout, Sidebar, KPI cards
│       ├── constants/           # Roles, sidebar configurations & status mappings
│       ├── context/             # AuthContext (JWT session & user profile)
│       ├── pages/               # Application view routes & role dashboards
│       ├── services/            # Axios API services with offline fallbacks
│       ├── App.jsx              # Router & RBAC-protected route definitions
│       └── main.jsx             # React DOM root entrypoint
├── docs/
│   └── screenshots/             # Production UI screenshots & diagrams
└── README.md                    # Comprehensive platform documentation
```

---

## Authors

<div align="center">

### Made by **Devanshi Vadiya** and **Parth Karetiya**

Built to modernize transport logistics and eliminate illegal dispatch decisions through automated system controls and real-time telemetry. TransitOps bridges mission-critical backend validation with a clean, responsive, and intuitive interface designed for managers, drivers, safety officers, and analysts alike.

</div>

---

<div align="center">
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F5A623,100:0A1628&height=100&section=footer" width="100%"/>
</div>
