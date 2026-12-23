ALTER TABLE rp_leads DROP CONSTRAINT IF EXISTS rp_leads_source_check;
ALTER TABLE rp_leads ADD CONSTRAINT rp_leads_source_check CHECK (source IN ('wa_lni','ct_registry','or_ccb','nyc_dcwp','orlando_btr','seattle_bl','nola_bl'));
