import { describe, it, expect } from 'vitest';
import { buildLcpCsv } from '@/lib/integrations/lcptracker';
import { buildEcprXml } from '@/lib/integrations/ecpr';
import { CEDAR_CREEK_CONTEXT, cedarCreekComputed } from './fixtures';

// Known-good samples for the Cedar Creek fixture. Generated from the engine and
// then locked in; the tie-out tests prove the numbers, these guard the format.
describe('export snapshots (known-good samples)', () => {
  const c = cedarCreekComputed();

  it('LCPtracker CSV', () => {
    expect(buildLcpCsv(CEDAR_CREEK_CONTEXT, c)).toMatchInlineSnapshot(`
      "ProjectName,DIRProjectID,ContractorName,PWCR,WeekEnding,EmployeeName,SSNLast4,WorkClassification,Mon,Tue,Wed,Thu,Fri,Sat,Sun,TotalHours,STHours,OTHours,DTHours,BaseRate,OTRate,DTRate,FringeRate,GrossPay
      "Cedar Creek Elementary, Gym Modernization",PWC-100-497213,Harland Builders Inc.,1000012345,2026-11-29,M. Delgado,4821,Carpenter (Journeyman),8,8,10,8,8,0,0,42,40,2,0,45.00,67.50,90.00,30.00,3195.00
      "Cedar Creek Elementary, Gym Modernization",PWC-100-497213,Harland Builders Inc.,1000012345,2026-11-29,J. Okafor,7310,Inside Wireman (Electrician),0,11,8,8,8,0,0,35,32,3,0,52.00,78.00,104.00,28.00,2878.00
      "Cedar Creek Elementary, Gym Modernization",PWC-100-497213,Harland Builders Inc.,1000012345,2026-11-29,S. Whitfield,2298,"Laborer, Group 1",8,8,8,8,8,0,0,40,40,0,0,38.00,57.00,76.00,24.50,2500.00
      "Cedar Creek Elementary, Gym Modernization",PWC-100-497213,Harland Builders Inc.,1000012345,2026-11-29,R. Castellanos,5540,Cement Mason,10,10,10,10,0,0,0,40,32,8,0,40.00,60.00,80.00,28.00,2880.00
      "Cedar Creek Elementary, Gym Modernization",PWC-100-497213,Harland Builders Inc.,1000012345,2026-11-29,T. Nguyen,6677,"Apprentice Carpenter, period 3 (70%)",8,8,8,0,0,0,0,24,24,0,0,31.50,47.25,63.00,30.00,1476.00"
    `);
  });

  it('DIR eCPR XML v2', () => {
    expect(buildEcprXml(CEDAR_CREEK_CONTEXT, c)).toMatchInlineSnapshot(`
      "<?xml version="1.0" encoding="UTF-8"?>
      <eCPR schemaVersion="2.0">
        <Payroll>
          <Contractor>Harland Builders Inc.</Contractor>
          <PWCRegistration>1000012345</PWCRegistration>
          <DIRProjectID>PWC-100-497213</DIRProjectID>
          <AwardingBody>Cedar Valley USD</AwardingBody>
          <County>Sacramento</County>
          <WeekEnding>2026-11-29</WeekEnding>
          <PayrollNumber>14</PayrollNumber>
        </Payroll>
        <Employees>
          <Employee>
            <Name>M. Delgado</Name>
            <SSNLast4>4821</SSNLast4>
            <WorkClassification>Carpenter (Journeyman)</WorkClassification>
            <StraightHours>40</StraightHours>
            <OvertimeHours>2</OvertimeHours>
            <DoubleTimeHours>0</DoubleTimeHours>
            <BaseRate>45.00</BaseRate>
            <FringeRate>30.00</FringeRate>
            <GrossWages>3195.00</GrossWages>
          </Employee>
          <Employee>
            <Name>J. Okafor</Name>
            <SSNLast4>7310</SSNLast4>
            <WorkClassification>Inside Wireman (Electrician)</WorkClassification>
            <StraightHours>32</StraightHours>
            <OvertimeHours>3</OvertimeHours>
            <DoubleTimeHours>0</DoubleTimeHours>
            <BaseRate>52.00</BaseRate>
            <FringeRate>28.00</FringeRate>
            <GrossWages>2878.00</GrossWages>
          </Employee>
          <Employee>
            <Name>S. Whitfield</Name>
            <SSNLast4>2298</SSNLast4>
            <WorkClassification>Laborer, Group 1</WorkClassification>
            <StraightHours>40</StraightHours>
            <OvertimeHours>0</OvertimeHours>
            <DoubleTimeHours>0</DoubleTimeHours>
            <BaseRate>38.00</BaseRate>
            <FringeRate>24.50</FringeRate>
            <GrossWages>2500.00</GrossWages>
          </Employee>
          <Employee>
            <Name>R. Castellanos</Name>
            <SSNLast4>5540</SSNLast4>
            <WorkClassification>Cement Mason</WorkClassification>
            <StraightHours>32</StraightHours>
            <OvertimeHours>8</OvertimeHours>
            <DoubleTimeHours>0</DoubleTimeHours>
            <BaseRate>40.00</BaseRate>
            <FringeRate>28.00</FringeRate>
            <GrossWages>2880.00</GrossWages>
          </Employee>
          <Employee>
            <Name>T. Nguyen</Name>
            <SSNLast4>6677</SSNLast4>
            <WorkClassification>Apprentice Carpenter, period 3 (70%)</WorkClassification>
            <StraightHours>24</StraightHours>
            <OvertimeHours>0</OvertimeHours>
            <DoubleTimeHours>0</DoubleTimeHours>
            <BaseRate>31.50</BaseRate>
            <FringeRate>30.00</FringeRate>
            <GrossWages>1476.00</GrossWages>
          </Employee>
        </Employees>
      </eCPR>"
    `);
  });
});
