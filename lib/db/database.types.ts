export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      ai_runs: {
        Row: {
          accepted: boolean | null
          confidence: number | null
          created_at: string
          feature: string
          firm_client_id: string | null
          id: string
          input_ref: string | null
          model: string | null
          output_json: Json | null
          provider: string | null
          reviewed_by: string | null
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean | null
          confidence?: number | null
          created_at?: string
          feature: string
          firm_client_id?: string | null
          id?: string
          input_ref?: string | null
          model?: string | null
          output_json?: Json | null
          provider?: string | null
          reviewed_by?: string | null
        }
        Update: {
          accepted?: boolean | null
          confidence?: number | null
          created_at?: string
          feature?: string
          firm_client_id?: string | null
          id?: string
          input_ref?: string | null
          model?: string | null
          output_json?: Json | null
          provider?: string | null
          reviewed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_runs_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor: string | null
          after_json: Json | null
          at: string
          before_json: Json | null
          entity: string
          entity_id: string | null
          firm_client_id: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          after_json?: Json | null
          at?: string
          before_json?: Json | null
          entity: string
          entity_id?: string | null
          firm_client_id?: string | null
          id?: string
        }
        Update: {
          action?: string
          actor?: string | null
          after_json?: Json | null
          at?: string
          before_json?: Json | null
          entity?: string
          entity_id?: string | null
          firm_client_id?: string | null
          id?: string
        }
        Relationships: []
      }
      audit_requests: {
        Row: {
          created_at: string
          due_on: string | null
          firm_client_id: string
          from_party: string | null
          id: string
          project_id: string | null
          received_on: string | null
          request_text: string | null
          response_path: string | null
          status: Database["public"]["Enums"]["audit_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          due_on?: string | null
          firm_client_id: string
          from_party?: string | null
          id?: string
          project_id?: string | null
          received_on?: string | null
          request_text?: string | null
          response_path?: string | null
          status?: Database["public"]["Enums"]["audit_status"]
        }
        Update: {
          created_at?: string
          due_on?: string | null
          firm_client_id?: string
          from_party?: string | null
          id?: string
          project_id?: string | null
          received_on?: string | null
          request_text?: string | null
          response_path?: string | null
          status?: Database["public"]["Enums"]["audit_status"]
        }
        Relationships: [
          {
            foreignKeyName: "audit_requests_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      cpr_exports: {
        Row: {
          created_at: string
          format: Database["public"]["Enums"]["export_format"]
          id: string
          payroll_id: string
          storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          format: Database["public"]["Enums"]["export_format"]
          id?: string
          payroll_id: string
          storage_path?: string | null
        }
        Update: {
          created_at?: string
          format?: Database["public"]["Enums"]["export_format"]
          id?: string
          payroll_id?: string
          storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cpr_exports_payroll_id_fkey"
            columns: ["payroll_id"]
            isOneToOne: false
            referencedRelation: "payrolls"
            referencedColumns: ["id"]
          },
        ]
      }
      determinations: {
        Row: {
          base_rate_cents: number
          classification: string
          content_hash: string | null
          county: string
          craft: string
          created_at: string
          det_code: string | null
          effective_on: string
          expires_on: string | null
          fringe_rate_cents: number
          id: string
          ot_rule_json: Json | null
          parsed_by: string | null
          predetermined_increases_json: Json | null
          source_url: string | null
          supersedes_id: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          base_rate_cents: number
          classification: string
          content_hash?: string | null
          county: string
          craft: string
          created_at?: string
          det_code?: string | null
          effective_on: string
          expires_on?: string | null
          fringe_rate_cents: number
          id?: string
          ot_rule_json?: Json | null
          parsed_by?: string | null
          predetermined_increases_json?: Json | null
          source_url?: string | null
          supersedes_id?: string | null
          version?: number
        }
        Update: {
          base_rate_cents?: number
          classification?: string
          content_hash?: string | null
          county?: string
          craft?: string
          created_at?: string
          det_code?: string | null
          effective_on?: string
          expires_on?: string | null
          fringe_rate_cents?: number
          id?: string
          ot_rule_json?: Json | null
          parsed_by?: string | null
          predetermined_increases_json?: Json | null
          source_url?: string | null
          supersedes_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "determinations_supersedes_id_fkey"
            columns: ["supersedes_id"]
            isOneToOne: false
            referencedRelation: "determinations"
            referencedColumns: ["id"]
          },
        ]
      }
      firm_clients: {
        Row: {
          created_at: string
          id: string
          name: string
          pwcr_number: string | null
          qbo_realm_id: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          pwcr_number?: string | null
          qbo_realm_id?: string | null
          type?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          pwcr_number?: string | null
          qbo_realm_id?: string | null
          type?: string | null
        }
        Relationships: []
      }
      payroll_lines: {
        Row: {
          classification: string
          computed_json: Json | null
          created_at: string
          determination_id: string | null
          hours_by_day_json: NonNullable<Json>
          id: string
          payroll_id: string
          worker_id: string | null
        }
        ComputedFields: never
        Insert: {
          classification: string
          computed_json?: Json | null
          created_at?: string
          determination_id?: string | null
          hours_by_day_json: NonNullable<Json>
          id?: string
          payroll_id: string
          worker_id?: string | null
        }
        Update: {
          classification?: string
          computed_json?: Json | null
          created_at?: string
          determination_id?: string | null
          hours_by_day_json?: NonNullable<Json>
          id?: string
          payroll_id?: string
          worker_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payroll_lines_determination_id_fkey"
            columns: ["determination_id"]
            isOneToOne: false
            referencedRelation: "determinations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_lines_payroll_id_fkey"
            columns: ["payroll_id"]
            isOneToOne: false
            referencedRelation: "payrolls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_lines_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "workers"
            referencedColumns: ["id"]
          },
        ]
      }
      payrolls: {
        Row: {
          certified_at: string | null
          certified_by: string | null
          computed_json: Json | null
          created_at: string
          id: string
          payroll_number: number
          project_id: string
          review_note: string | null
          review_state: Database["public"]["Enums"]["payroll_review_state"]
          status: Database["public"]["Enums"]["payroll_status"]
          submitted_at: string | null
          submitted_by: string | null
          week_ending: string
        }
        ComputedFields: never
        Insert: {
          certified_at?: string | null
          certified_by?: string | null
          computed_json?: Json | null
          created_at?: string
          id?: string
          payroll_number: number
          project_id: string
          review_note?: string | null
          review_state?: Database["public"]["Enums"]["payroll_review_state"]
          status?: Database["public"]["Enums"]["payroll_status"]
          submitted_at?: string | null
          submitted_by?: string | null
          week_ending: string
        }
        Update: {
          certified_at?: string | null
          certified_by?: string | null
          computed_json?: Json | null
          created_at?: string
          id?: string
          payroll_number?: number
          project_id?: string
          review_note?: string | null
          review_state?: Database["public"]["Enums"]["payroll_review_state"]
          status?: Database["public"]["Enums"]["payroll_status"]
          submitted_at?: string | null
          submitted_by?: string | null
          week_ending?: string
        }
        Relationships: [
          {
            foreignKeyName: "payrolls_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          awarding_body: string | null
          bid_advertised_on: string | null
          county: string | null
          created_at: string
          dir_project_id: string | null
          firm_client_id: string
          id: string
          name: string
          status: Database["public"]["Enums"]["project_status"]
        }
        ComputedFields: never
        Insert: {
          awarding_body?: string | null
          bid_advertised_on?: string | null
          county?: string | null
          created_at?: string
          dir_project_id?: string | null
          firm_client_id: string
          id?: string
          name: string
          status?: Database["public"]["Enums"]["project_status"]
        }
        Update: {
          awarding_body?: string | null
          bid_advertised_on?: string | null
          county?: string | null
          created_at?: string
          dir_project_id?: string | null
          firm_client_id?: string
          id?: string
          name?: string
          status?: Database["public"]["Enums"]["project_status"]
        }
        Relationships: [
          {
            foreignKeyName: "projects_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      qbo_account_mappings: {
        Row: {
          class_ref: string
          created_at: string
          firm_client_id: string
          fringe_payable_account_ref: string
          id: string
          job_fringe_account_ref: string
          job_wages_account_ref: string
          project_id: string | null
          sub_customer_ref: string
          updated_at: string
          wages_payable_account_ref: string
        }
        ComputedFields: never
        Insert: {
          class_ref: string
          created_at?: string
          firm_client_id: string
          fringe_payable_account_ref: string
          id?: string
          job_fringe_account_ref: string
          job_wages_account_ref: string
          project_id?: string | null
          sub_customer_ref: string
          updated_at?: string
          wages_payable_account_ref: string
        }
        Update: {
          class_ref?: string
          created_at?: string
          firm_client_id?: string
          fringe_payable_account_ref?: string
          id?: string
          job_fringe_account_ref?: string
          job_wages_account_ref?: string
          project_id?: string | null
          sub_customer_ref?: string
          updated_at?: string
          wages_payable_account_ref?: string
        }
        Relationships: [
          {
            foreignKeyName: "qbo_account_mappings_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qbo_account_mappings_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      qbo_connections: {
        Row: {
          access_token_enc: string | null
          env: string
          expires_at: string | null
          firm_client_id: string
          needs_reauth: boolean
          realm_id: string | null
          refresh_expires_at: string | null
          refresh_token_enc: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token_enc?: string | null
          env?: string
          expires_at?: string | null
          firm_client_id: string
          needs_reauth?: boolean
          realm_id?: string | null
          refresh_expires_at?: string | null
          refresh_token_enc?: string | null
          updated_at?: string
        }
        Update: {
          access_token_enc?: string | null
          env?: string
          expires_at?: string | null
          firm_client_id?: string
          needs_reauth?: boolean
          realm_id?: string | null
          refresh_expires_at?: string | null
          refresh_token_enc?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "qbo_connections_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: true
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      qbo_journal_posts: {
        Row: {
          created_at: string
          doc_number: string
          firm_client_id: string
          id: string
          last_error: string | null
          payroll_id: string
          posted_at: string | null
          posted_gross_cents: number | null
          qbo_entry_id: string | null
          qbo_sync_token: string | null
          realm_id: string
          request_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          doc_number: string
          firm_client_id: string
          id?: string
          last_error?: string | null
          payroll_id: string
          posted_at?: string | null
          posted_gross_cents?: number | null
          qbo_entry_id?: string | null
          qbo_sync_token?: string | null
          realm_id: string
          request_id: string
          status?: string
        }
        Update: {
          created_at?: string
          doc_number?: string
          firm_client_id?: string
          id?: string
          last_error?: string | null
          payroll_id?: string
          posted_at?: string | null
          posted_gross_cents?: number | null
          qbo_entry_id?: string | null
          qbo_sync_token?: string | null
          realm_id?: string
          request_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "qbo_journal_posts_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qbo_journal_posts_payroll_id_fkey"
            columns: ["payroll_id"]
            isOneToOne: true
            referencedRelation: "payrolls"
            referencedColumns: ["id"]
          },
        ]
      }
      regulatory_fetches: {
        Row: {
          bytes: number | null
          content_hash: string
          fetched_at: string
          format: string | null
          http_status: number | null
          id: string
          parse_shape_ok: boolean
          provider: string
          raw_text: string | null
          scope: Json | null
          source_url: string | null
          storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          content_hash: string
          fetched_at?: string
          format?: string | null
          http_status?: number | null
          id?: string
          parse_shape_ok?: boolean
          provider: string
          raw_text?: string | null
          scope?: Json | null
          source_url?: string | null
          storage_path?: string | null
        }
        Update: {
          bytes?: number | null
          content_hash?: string
          fetched_at?: string
          format?: string | null
          http_status?: number | null
          id?: string
          parse_shape_ok?: boolean
          provider?: string
          raw_text?: string | null
          scope?: Json | null
          source_url?: string | null
          storage_path?: string | null
        }
        Relationships: []
      }
      regulatory_watch_flags: {
        Row: {
          classification: string | null
          content_hash: string
          county: string | null
          craft: string | null
          created_at: string
          cycle_id: string | null
          det_code: string | null
          diff_json: Json | null
          fetch_id: string | null
          id: string
          in_force_determination_id: string | null
          proposed_base_rate_cents: number | null
          proposed_effective_on: string | null
          proposed_expires_on: string | null
          proposed_fringe_rate_cents: number | null
          proposed_ot_rule_json: Json | null
          proposed_predetermined_increases_json: Json | null
          provider: string | null
          reject_reason: string | null
          resulting_determination_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          source_url: string | null
          status: Database["public"]["Enums"]["regwatch_status"]
          wd_number: string | null
          wd_revision: string | null
        }
        ComputedFields: never
        Insert: {
          classification?: string | null
          content_hash: string
          county?: string | null
          craft?: string | null
          created_at?: string
          cycle_id?: string | null
          det_code?: string | null
          diff_json?: Json | null
          fetch_id?: string | null
          id?: string
          in_force_determination_id?: string | null
          proposed_base_rate_cents?: number | null
          proposed_effective_on?: string | null
          proposed_expires_on?: string | null
          proposed_fringe_rate_cents?: number | null
          proposed_ot_rule_json?: Json | null
          proposed_predetermined_increases_json?: Json | null
          provider?: string | null
          reject_reason?: string | null
          resulting_determination_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_url?: string | null
          status?: Database["public"]["Enums"]["regwatch_status"]
          wd_number?: string | null
          wd_revision?: string | null
        }
        Update: {
          classification?: string | null
          content_hash?: string
          county?: string | null
          craft?: string | null
          created_at?: string
          cycle_id?: string | null
          det_code?: string | null
          diff_json?: Json | null
          fetch_id?: string | null
          id?: string
          in_force_determination_id?: string | null
          proposed_base_rate_cents?: number | null
          proposed_effective_on?: string | null
          proposed_expires_on?: string | null
          proposed_fringe_rate_cents?: number | null
          proposed_ot_rule_json?: Json | null
          proposed_predetermined_increases_json?: Json | null
          provider?: string | null
          reject_reason?: string | null
          resulting_determination_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_url?: string | null
          status?: Database["public"]["Enums"]["regwatch_status"]
          wd_number?: string | null
          wd_revision?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "regulatory_watch_flags_fetch_id_fkey"
            columns: ["fetch_id"]
            isOneToOne: false
            referencedRelation: "regulatory_fetches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regulatory_watch_flags_in_force_determination_id_fkey"
            columns: ["in_force_determination_id"]
            isOneToOne: false
            referencedRelation: "determinations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regulatory_watch_flags_resulting_determination_id_fkey"
            columns: ["resulting_determination_id"]
            isOneToOne: false
            referencedRelation: "determinations"
            referencedColumns: ["id"]
          },
        ]
      }
      rules: {
        Row: {
          created_at: string
          description: string | null
          effective_on: string
          id: string
          key: string
          params_json: Json | null
          source: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          effective_on: string
          id?: string
          key: string
          params_json?: Json | null
          source?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          effective_on?: string
          id?: string
          key?: string
          params_json?: Json | null
          source?: string | null
          version?: number
        }
        Relationships: []
      }
      user_firm_clients: {
        Row: {
          created_at: string
          firm_client_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          firm_client_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          firm_client_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_firm_clients_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      user_profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          role: Database["public"]["Enums"]["user_role"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          role?: Database["public"]["Enums"]["user_role"]
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          role?: Database["public"]["Enums"]["user_role"]
        }
        Relationships: []
      }
      workers: {
        Row: {
          created_at: string
          default_classification: string | null
          firm_client_id: string
          id: string
          name: string
          ssn_last4: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_classification?: string | null
          firm_client_id: string
          id?: string
          name: string
          ssn_last4?: string | null
        }
        Update: {
          created_at?: string
          default_classification?: string | null
          firm_client_id?: string
          id?: string
          name?: string
          ssn_last4?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "workers_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      advance_payroll_filing: {
        Args: {
          p_payroll_id: string
          p_target: Database["public"]["Enums"]["payroll_status"]
        }
        Returns: Database["public"]["Tables"]["payrolls"]["Row"]
      }
      app_has_client: { Args: { fc: string }; Returns: boolean }
      app_is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      app_user_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["user_role"]
      }
      approve_regulatory_flag: {
        Args: { p_flag_id: string }
        Returns: Database["public"]["Tables"]["determinations"]["Row"]
      }
      attach_audit_response: {
        Args: { p_ai_run_id: string; p_id: string; p_response_path: string }
        Returns: Database["public"]["Tables"]["audit_requests"]["Row"]
      }
      certify_payroll: {
        Args: { p_computed: Json; p_payroll_id: string }
        Returns: Database["public"]["Tables"]["payrolls"]["Row"]
      }
      close_audit_request: {
        Args: { p_id: string }
        Returns: Database["public"]["Tables"]["audit_requests"]["Row"]
      }
      create_audit_request: {
        Args: {
          p_firm_client_id: string
          p_from_party: string
          p_project_id: string
          p_received_on: string
          p_request_text: string
        }
        Returns: Database["public"]["Tables"]["audit_requests"]["Row"]
      }
      log_admin_event: {
        Args: {
          p_action: string
          p_after: Json
          p_entity: string
          p_entity_id: string
          p_firm_client_id: string
        }
        Returns: undefined
      }
      log_compliance_event: {
        Args: {
          p_action: string
          p_after: Json
          p_entity: string
          p_entity_id: string
          p_firm_client_id: string
        }
        Returns: undefined
      }
      reject_regulatory_flag: {
        Args: { p_flag_id: string; p_reason: string }
        Returns: Database["public"]["Tables"]["regulatory_watch_flags"]["Row"]
      }
      request_changes: {
        Args: { p_note: string; p_payroll_id: string }
        Returns: Database["public"]["Tables"]["payrolls"]["Row"]
      }
      submit_for_review: {
        Args: { p_payroll_id: string }
        Returns: Database["public"]["Tables"]["payrolls"]["Row"]
      }
    }
    Enums: {
      audit_status: "open" | "closed"
      export_format: "lcptracker_csv" | "dir_ecpr_xml" | "wh347"
      payroll_review_state: "preparing" | "submitted" | "changes_requested"
      payroll_status: "draft" | "certified" | "lcp_review" | "filed"
      project_status: "active" | "flag" | "closeout" | "archived"
      regwatch_status: "pending" | "approved" | "rejected" | "superseded"
      user_role: "offshore_preparer" | "onshore_approver" | "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      audit_status: ["open", "closed"],
      export_format: ["lcptracker_csv", "dir_ecpr_xml", "wh347"],
      payroll_review_state: ["preparing", "submitted", "changes_requested"],
      payroll_status: ["draft", "certified", "lcp_review", "filed"],
      project_status: ["active", "flag", "closeout", "archived"],
      regwatch_status: ["pending", "approved", "rejected", "superseded"],
      user_role: ["offshore_preparer", "onshore_approver", "admin"],
    },
  },
} as const
