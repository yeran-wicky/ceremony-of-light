ALTER TABLE ceremony ADD COLUMN lamp_count INTEGER NOT NULL DEFAULT 8 CHECK (lamp_count BETWEEN 1 AND 48);
--> statement-breakpoint
ALTER TABLE ceremony ADD COLUMN layout TEXT NOT NULL DEFAULT 'balanced';
--> statement-breakpoint
ALTER TABLE ceremony ADD COLUMN lit_mask INTEGER CHECK (lit_mask BETWEEN 0 AND 281474976710655);
